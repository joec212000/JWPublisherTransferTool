import * as fs from "node:fs";
import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as iam from "aws-cdk-lib/aws-iam";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as targets from "aws-cdk-lib/aws-route53-targets";
import * as s3 from "aws-cdk-lib/aws-s3";
import { Construct } from "constructs";

export interface SiteStackProps extends cdk.StackProps {
  /** GitHub "owner/repo" allowed to deploy. */
  githubRepo: string;
  /** Only this branch may assume the deploy role. */
  githubBranch: string;
  /** Custom domain, for example "transfer.example.org". Optional. */
  domainName?: string;
  /** Route 53 hosted zone that holds the domain. Required with domainName. */
  hostedZoneId?: string;
  hostedZoneName?: string;
  existingGithubOidcProviderArn?: string;
}

export class SiteStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: SiteStackProps) {
    super(scope, id, props);

    // Same headers the local FastAPI app sends. The file is generated from
    // app/main.py and a unit test fails if it goes stale.
    const headers: Record<string, string> = JSON.parse(
      fs.readFileSync(path.join(__dirname, "..", "security-headers.json"), "utf-8"),
    );

    // Private bucket. Only CloudFront (through OAC) can read it.
    const bucket = new s3.Bucket(this, "SiteBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      lifecycleRules: [{ noncurrentVersionExpiration: cdk.Duration.days(90) }],
    });

    // /export, /import, /help, /terms -> the matching .html file
    const rewrite = new cloudfront.Function(this, "CleanUrls", {
      comment: "Serve /export, /import, /help and /terms from the matching .html files",
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(`
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  if (uri.length > 1 && uri.charAt(uri.length - 1) === '/') {
    uri = uri.slice(0, -1);
  }
  if (uri === '/export' || uri === '/import' || uri === '/help' || uri === '/terms') {
    request.uri = uri + '.html';
  }
  return request;
}
`),
    });

    const responseHeaders = new cloudfront.ResponseHeadersPolicy(this, "SecurityHeaders", {
      comment: "Security headers copied from app/main.py",
      customHeadersBehavior: {
        customHeaders: Object.entries(headers).map(([header, value]) => ({
          header,
          value,
          override: true,
        })),
      },
    });

    // Asset URLs end in ?v=<content hash>. Keep that in the cache key so a new
    // version is never answered with an older copy of the same file.
    const cachePolicy = new cloudfront.CachePolicy(this, "CachePolicy", {
      comment: "Cache by path and the v= content hash",
      defaultTtl: cdk.Duration.days(1),
      minTtl: cdk.Duration.seconds(0),
      maxTtl: cdk.Duration.days(365),
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.allowList("v"),
      headerBehavior: cloudfront.CacheHeaderBehavior.none(),
      cookieBehavior: cloudfront.CacheCookieBehavior.none(),
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
    });

    // A custom domain is what lets CloudFront enforce TLS 1.2 or later. On the
    // default *.cloudfront.net address CloudFront keeps its own minimum.
    let certificate: acm.ICertificate | undefined;
    let zone: route53.IHostedZone | undefined;
    if (props.domainName) {
      if (!props.hostedZoneId || !props.hostedZoneName) {
        throw new Error("domainName needs hostedZoneId and hostedZoneName (context values).");
      }
      zone = route53.HostedZone.fromHostedZoneAttributes(this, "Zone", {
        hostedZoneId: props.hostedZoneId,
        zoneName: props.hostedZoneName,
      });
      certificate = new acm.Certificate(this, "Certificate", {
        domainName: props.domainName,
        validation: acm.CertificateValidation.fromDns(zone),
      });
    }

    const distribution = new cloudfront.Distribution(this, "Distribution", {
      comment: "JW Publisher Transfer Tool",
      defaultRootObject: "index.html",
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      minimumProtocolVersion: certificate
        ? cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021
        : undefined,
      domainNames: props.domainName ? [props.domainName] : undefined,
      certificate,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        cachePolicy: cachePolicy,
        compress: true,
        responseHeadersPolicy: responseHeaders,
        functionAssociations: [
          { function: rewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST },
        ],
      },
      // A private bucket answers 403 for missing keys. Show a real 404 instead.
      errorResponses: [
        { httpStatus: 403, responseHttpStatus: 404, responsePagePath: "/index.html", ttl: cdk.Duration.minutes(1) },
        { httpStatus: 404, responseHttpStatus: 404, responsePagePath: "/index.html", ttl: cdk.Duration.minutes(1) },
      ],
    });

    if (props.domainName && zone) {
      const target = route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution));
      new route53.ARecord(this, "AliasA", { zone, recordName: props.domainName, target });
      new route53.AaaaRecord(this, "AliasAAAA", { zone, recordName: props.domainName, target });
    }

    // GitHub Actions deploys with short-lived credentials. No access keys.
    const provider = props.existingGithubOidcProviderArn
      ? iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
          this,
          "GithubOidc",
          props.existingGithubOidcProviderArn,
        )
      : new iam.OpenIdConnectProvider(this, "GithubOidc", {
          url: "https://token.actions.githubusercontent.com",
          clientIds: ["sts.amazonaws.com"],
        });

    const deployRole = new iam.Role(this, "GithubDeployRole", {
      roleName: "jw-transfer-tool-github-deploy",
      description: "Lets the main branch of the repo upload the static site and invalidate CloudFront",
      maxSessionDuration: cdk.Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
        StringEquals: {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": `repo:${props.githubRepo}:ref:refs/heads/${props.githubBranch}`,
        },
      }),
    });

    deployRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["s3:ListBucket", "s3:GetBucketLocation"],
        resources: [bucket.bucketArn],
      }),
    );
    deployRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["s3:PutObject", "s3:DeleteObject"],
        resources: [bucket.arnForObjects("*")],
      }),
    );
    deployRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["cloudfront:CreateInvalidation"],
        resources: [
          this.formatArn({
            service: "cloudfront",
            region: "",
            resource: "distribution",
            resourceName: distribution.distributionId,
          }),
        ],
      }),
    );

    new cdk.CfnOutput(this, "SiteUrl", {
      value: props.domainName ? `https://${props.domainName}` : `https://${distribution.distributionDomainName}`,
    });
    new cdk.CfnOutput(this, "BucketName", { value: bucket.bucketName });
    new cdk.CfnOutput(this, "DistributionId", { value: distribution.distributionId });
    new cdk.CfnOutput(this, "DeployRoleArn", { value: deployRole.roleArn });
  }
}
