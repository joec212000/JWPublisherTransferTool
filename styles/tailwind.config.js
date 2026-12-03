/** Tailwind CSS 3 build settings. Run `python scripts/build_css.py` after changing classes. */
module.exports = {
  // Every file that can contain a class name. Third-party libraries are left out.
  content: ['./app/templates/**/*.html', './static/*.js'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#eef2ff', 100: '#e0e7ff', 200: '#c7d2fe', 500: '#6366f1', 600: '#4f46e5', 700: '#4338ca' },
      },
    },
  },
};
