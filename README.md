# Harmonic — Polyphonic Guitar Tuner

A beautiful, web-based guitar tuner that can detect multiple strings simultaneously. Strum one string or all six — it hears them all.

![Harmonic Guitar Tuner](screenshot.png)

## Features

- **Polyphonic Detection**: Detects multiple strings played simultaneously using FFT analysis
- **Real-time Visualization**: See the frequency spectrum with highlighted string frequencies
- **Precise Tuning**: Shows cents deviation with ±5 cents accuracy for "in tune" status
- **Beautiful UI**: Warm amber aesthetic inspired by guitar wood tones
- **Standard Tuning**: E2, A2, D3, G3, B3, E4 (standard guitar tuning)

## How It Works

1. Click "Start Listening" to enable microphone access
2. Strum your guitar — one string or multiple
3. Watch the real-time visualization:
   - Each string shows whether it's flat (red), sharp (blue), or in tune (green)
   - The cents indicator shows how far off each string is
   - The spectrum display highlights detected frequencies

## Technical Details

- Uses the Web Audio API with high-resolution FFT (8192 samples)
- Parabolic interpolation for sub-bin frequency accuracy
- Peak detection in frequency bands corresponding to each string
- No external dependencies — pure vanilla JavaScript

## Running Locally

Simply serve the files with any static server:

```bash
# Using Python
python3 -m http.server 8080

# Using Node.js (npx)
npx serve -p 8080

# Using PHP
php -S localhost:8080
```

Then open http://localhost:8080 in your browser.

## Browser Support

Works in modern browsers with Web Audio API support:
- Chrome/Edge (recommended)
- Firefox
- Safari

## Note

For best results:
- Use in a quiet environment
- Hold the guitar close to your microphone
- Play strings individually for the most accurate readings
- When strumming all strings, let them ring clearly

## License

MIT
