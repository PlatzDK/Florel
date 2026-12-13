/**
 * Tailwind CSS 3 configuration for the static site.
 * Built locally (npm run build:css) – the site loads no CSS from a CDN.
 * `content` must list every file that contains class names, including
 * classes assembled in JavaScript (gallery grid, map, language buttons).
 */
/** @type {import('tailwindcss').Config} */
module.exports = {
    content: ['./index.html', './assets/js/**/*.js'],
    theme: {
        extend: {
            colors: {
                // Earth tones
                forest: '#0F1612', // Deepest Green/Black
                peat: '#1A1E1C', // Dark Soil
                sand: '#E3DDD3', // Light Sand text

                // Water reflections (cool tones)
                slate: '#2C3534', // Rocks/Water shadow
                teal: '#1B3B36', // Deep Water
                smoke: '#8A9694', // Muted Text

                // Accents (prey highlights)
                copper: '#B87D4B', // Bronze/Sunlight
                rust: '#9A5B38', // Burnt Orange
                junebug: '#4A3B4F', // Deep Purple Accent
            },
            fontFamily: {
                sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
            },
        },
    },
    plugins: [],
};
