const variables = {
  surface: '--SmartThemeBlurTintColor',
  text: '--SmartThemeBodyColor',
  border: '--SmartThemeBorderColor',
  accent: '--SmartThemeQuoteColor',
};
let lastKey;
let lastTheme;
let sampleContext;

export function readTheme(panel) {
  const computed = getComputedStyle(panel);
  const fallbackDark = matchMedia('(prefers-color-scheme: dark)').matches;
  const palette = Object.fromEntries(Object.entries(variables)
    .map(([name, css]) => [name, computed.getPropertyValue(css).trim()])
    .filter(([, value]) => value && CSS.supports('color', value)));
  const key = JSON.stringify([fallbackDark, palette]);
  if (key === lastKey) return lastTheme;

  // Sample the theme against a solid base so translucent ST palettes stay legible in the frame.
  if (sampleContext === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    sampleContext = canvas.getContext('2d', { willReadFrequently: true });
  }
  const context = sampleContext;
  if (!context) return { palette, dark: fallbackDark };

  function sample(color, base) {
    context.fillStyle = base;
    context.fillRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }

  const text = sample(palette.text || (fallbackDark ? '#e7edf8' : '#202b36'), fallbackDark ? '#e7edf8' : '#202b36');
  const lightText = luminance(text) > 0.45;
  const background = lightText ? '#17202c' : '#f4f5f6';
  const surface = sample(palette.surface || background, background);
  const dark = luminance(surface) < 0.35;
  palette.surface = `rgb(${surface.join(', ')})`;
  if (palette.text && (Math.max(luminance(text), luminance(surface)) + .05) / (Math.min(luminance(text), luminance(surface)) + .05) >= 4.5) {
    palette.text = `rgb(${text.join(', ')})`;
  } else {
    delete palette.text;
  }
  lastKey = key;
  lastTheme = { palette, dark };
  return lastTheme;
}

function luminance(rgb) {
  const [r, g, b] = rgb.map(value => {
    const channel = value / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}
