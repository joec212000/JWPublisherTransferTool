import * as cdk from "aws-cdk-lib";
import { SiteStack } from "../lib/site-stack";

const app = new cdk.App();

// Everything lives in us-east-1: CloudFront only accepts ACM certificates
// from that region, and keeping the bucket there avoids a second stack.
new SiteStack(app, "JwTransferToolSite", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: "us-east-1",
  },
  description: "Static site for the JW Publisher Transfer Tool",
  terminationProtection: true,
  githubRepo: app.node.tryGetContext("githubRepo") ?? "joec212000/JWPublisherTransferTool",
  githubBranch: app.node.tryGetContext("githubBranch") ?? "main",
  // Optional. Leave unset to use the free *.cloudfront.net address.
  domainName: app.node.tryGetContext("domainName"),
  hostedZoneId: app.node.tryGetContext("hostedZoneId"),
  hostedZoneName: app.node.tryGetContext("hostedZoneName"),
  // Optional. An account can only have one GitHub OIDC provider; pass its ARN
  // if one already exists.
  existingGithubOidcProviderArn: app.node.tryGetContext("existingGithubOidcProviderArn"),
});
