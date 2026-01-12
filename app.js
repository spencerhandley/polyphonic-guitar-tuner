/**
 * Harmonic - Polyphonic Guitar Tuner
 * Uses harmonic template matching with subharmonic verification
 * for accurate polyphonic pitch detection
 */

/**
 * HarmonicTemplate - Precomputed spectral signature for each string
 * Includes fundamental and harmonics with expected amplitude weights
 */
class HarmonicTemplate {
    constructor(stringNum, note, fundamental, safeRange) {
        this.string = stringNum;
        this.note = note;
        this.fundamental = fundamental;
        this.safeRange = safeRange; // [min, max] Hz for fundamental-only measurement
        
        // Build harmonic series with typical guitar amplitude rolloff (~6dB/octave)
        // Weights represent relative expected amplitude
        this.harmonics = [];
        for (let h = 1; h <= 8; h++) {
            this.harmonics.push({
                harmonic: h,
                freq: fundamental * h,
                weight: 1 / Math.pow(h, 0.8) // Rolloff model
            });
        }
        
        // Subharmonic check frequencies (if these exist, our "fundamental" is actually a harmonic)
        this.subharmonics = [
            { divisor: 2, freq: fundamental / 2 },
            { divisor: 3, freq: fundamental / 3 },
            { divisor: 4, freq: fundamental / 4 }
        ];
    }
}

class GuitarTuner {
    constructor() {
        // Instrument presets with their tunings
        this.instrumentPresets = {
            guitar: [
                { string: 6, note: 'E2', freq: 82.41, range: [72, 98] },
                { string: 5, note: 'A2', freq: 110.00, range: [98, 128] },
                { string: 4, note: 'D3', freq: 146.83, range: [132, 162] },
                { string: 3, note: 'G3', freq: 196.00, range: [180, 215] },
                { string: 2, note: 'B3', freq: 246.94, range: [232, 265] },
                { string: 1, note: 'E4', freq: 329.63, range: [312, 352] }
            ],
            bass: [
                { string: 4, note: 'E1', freq: 41.20, range: [36, 48] },
                { string: 3, note: 'A1', freq: 55.00, range: [48, 64] },
                { string: 2, note: 'D2', freq: 73.42, range: [66, 85] },
                { string: 1, note: 'G2', freq: 98.00, range: [88, 110] }
            ],
            ukulele: [
                { string: 4, note: 'G4', freq: 392.00, range: [375, 410] },
                { string: 3, note: 'C4', freq: 261.63, range: [250, 275] },
                { string: 2, note: 'E4', freq: 329.63, range: [312, 350] },
                { string: 1, note: 'A4', freq: 440.00, range: [420, 460] }
            ],
            violin: [
                { string: 4, note: 'G3', freq: 196.00, range: [180, 215] },
                { string: 3, note: 'D4', freq: 293.66, range: [275, 310] },
                { string: 2, note: 'A4', freq: 440.00, range: [420, 460] },
                { string: 1, note: 'E5', freq: 659.25, range: [630, 690] }
            ],
            mandolin: [
                { string: 4, note: 'G3', freq: 196.00, range: [180, 215] },
                { string: 3, note: 'D4', freq: 293.66, range: [275, 310] },
                { string: 2, note: 'A4', freq: 440.00, range: [420, 460] },
                { string: 1, note: 'E5', freq: 659.25, range: [630, 690] }
            ],
            banjo: [
                { string: 5, note: 'G4', freq: 392.00, range: [375, 410] },
                { string: 4, note: 'D3', freq: 146.83, range: [132, 162] },
                { string: 3, note: 'G3', freq: 196.00, range: [180, 215] },
                { string: 2, note: 'B3', freq: 246.94, range: [232, 265] },
                { string: 1, note: 'D4', freq: 293.66, range: [275, 310] }
            ],
            cello: [
                { string: 4, note: 'C2', freq: 65.41, range: [58, 75] },
                { string: 3, note: 'G2', freq: 98.00, range: [88, 110] },
                { string: 2, note: 'D3', freq: 146.83, range: [132, 162] },
                { string: 1, note: 'A3', freq: 220.00, range: [205, 235] }
            ]
        };
        
        // Current instrument
        this.currentInstrument = 'guitar';
        
        // Build harmonic templates for current instrument
        this.buildTemplates();
        
        // Audio context and nodes
        this.audioContext = null;
        this.analyser = null;
        this.microphone = null;
        this.stream = null;
        
        // Analysis settings - HIGH RESOLUTION for accuracy
        this.fftSize = 16384;              // ~2.7 Hz bin resolution at 44.1kHz
        this.smoothingTimeConstant = 0.4;  // More smoothing for stability
        this.minDecibels = -100;
        this.maxDecibels = -10;
        
        // State
        this.isListening = false;
        this.animationId = null;
        
        // Buffers
        this.frequencyData = null;
        this.linearMagnitude = null;       // Linear magnitude for better interpolation
        this.binSize = 0;
        
        // Adaptive noise floor
        this.noiseFloor = -85;             // Will be updated dynamically
        this.noiseFloorBuffer = [];        // Rolling buffer for noise estimation
        this.noiseFloorBufferSize = 20;
        
        // Detection thresholds
        this.activationThreshold = -70;    // dB needed to consider a string active
        this.subharmonicThreshold = -72;   // dB to consider subharmonic present
        this.sensitivity = 0.7;
        
        // HPS settings (Harmonic Product Spectrum)
        this.hpsHarmonics = 4;             // Number of harmonics to use in HPS
        
        // Temporal smoothing for accuracy (user preference)
        this.analysisInterval = 100;       // Analyze every 100ms
        this.lastAnalysisTime = 0;
        this.bufferSize = 5;               // Average 5 readings (~500ms window)
        this.activationFrames = 3;         // Require 3 consecutive detections
        
        // Per-string state tracking
        this.stringStates = {};
        for (let i = 1; i <= 6; i++) {
            this.stringStates[i] = {
                active: false,
                score: 0,                  // Template match score
                detectedFreq: 0,
                cents: 0,
                smoothedCents: 0,
                centsBuffer: [],
                confidence: 0,
                holdFrames: 0
            };
        }
        this.holdTime = 10;                // Frames to hold after signal loss
        
        // DOM elements
        this.startBtn = document.getElementById('start-btn');
        this.statusText = document.querySelector('.status-text');
        this.statusContainer = document.querySelector('.status');
        this.canvas = document.getElementById('spectrum');
        this.ctx = this.canvas.getContext('2d');
        this.sensitivitySlider = document.getElementById('sensitivity');
        this.sensitivityValue = document.getElementById('sensitivity-value');
        
        // String DOM elements
        this.stringElements = {};
        document.querySelectorAll('.string-wrapper').forEach(el => {
            const stringNum = parseInt(el.dataset.string);
            this.stringElements[stringNum] = {
                wrapper: el,
                cents: el.querySelector('.cents'),
                tuningNeedle: el.querySelector('.tuning-needle'),
                noteName: el.querySelector('.note-name'),
                frequency: el.querySelector('.frequency')
            };
        });
        
        // Instrument selector
        this.instrumentSelect = document.getElementById('instrument-select');
        
        this.init();
    }
    
    buildTemplates() {
        const preset = this.instrumentPresets[this.currentInstrument];
        this.templates = preset.map(p => 
            new HarmonicTemplate(p.string, p.note, p.freq, p.range)
        );
        
        // Legacy strings array for compatibility
        this.strings = this.templates.map(t => ({
            string: t.string,
            note: t.note,
            freq: t.fundamental
        }));
    }
    
    switchInstrument(instrumentName) {
        const wasListening = this.isListening;
        
        // Stop listening if active
        if (wasListening) {
            this.stopListening();
        }
        
        // Switch instrument
        this.currentInstrument = instrumentName;
        this.buildTemplates();
        
        // Reset string states
        for (let i = 1; i <= 6; i++) {
            this.stringStates[i] = {
                active: false,
                score: 0,
                detectedFreq: 0,
                cents: 0,
                smoothedCents: 0,
                centsBuffer: [],
                confidence: 0,
                holdFrames: 0
            };
        }
        
        // Update UI to show/hide strings and update labels
        this.updateInstrumentUI();
        
        // Restart if was listening
        if (wasListening) {
            this.startListening();
        }
    }
    
    updateInstrumentUI() {
        const preset = this.instrumentPresets[this.currentInstrument];
        const usedStrings = preset.map(p => p.string);
        
        // Update each string element
        for (let i = 1; i <= 6; i++) {
            const elements = this.stringElements[i];
            const stringData = preset.find(p => p.string === i);
            
            if (stringData) {
                // Show and update this string
                elements.wrapper.style.display = 'grid';
                elements.noteName.textContent = stringData.note;
                elements.frequency.textContent = `${stringData.freq.toFixed(2)} Hz`;
                elements.wrapper.classList.remove('active', 'in-tune', 'flat', 'sharp');
                elements.cents.textContent = '--';
                elements.tuningNeedle.style.left = '50%';
            } else {
                // Hide this string
                elements.wrapper.style.display = 'none';
            }
        }
    }
    
    init() {
        this.startBtn.addEventListener('click', () => this.toggleListening());
        this.resizeCanvas();
        window.addEventListener('resize', () => this.resizeCanvas());
        this.drawIdleSpectrum();
        
        // Instrument selector
        if (this.instrumentSelect) {
            this.instrumentSelect.addEventListener('change', (e) => {
                this.switchInstrument(e.target.value);
            });
        }
        
        // Sensitivity control
        if (this.sensitivitySlider) {
            this.sensitivitySlider.value = this.sensitivity * 100;
            this.updateSensitivityDisplay();
            this.sensitivitySlider.addEventListener('input', (e) => {
                this.sensitivity = e.target.value / 100;
                this.updateSensitivityDisplay();
                this.updateThresholds();
            });
        }
        
        // Page visibility - stop listening when user switches tabs/apps (especially on mobile)
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && this.isListening) {
                this.stopListening();
            }
        });
        
        // Initialize UI for current instrument
        this.updateInstrumentUI();
        
        // Auto-start listening when page loads
        this.startListening();
    }
    
    updateSensitivityDisplay() {
        if (this.sensitivityValue) {
            this.sensitivityValue.textContent = Math.round(this.sensitivity * 100) + '%';
        }
    }
    
    updateThresholds() {
        // Higher sensitivity = lower thresholds (easier to detect)
        this.activationThreshold = -60 - (this.sensitivity * 20);  // -60 to -80
        this.subharmonicThreshold = -62 - (this.sensitivity * 20); // -62 to -82
    }
    
    resizeCanvas() {
        const container = this.canvas.parentElement;
        const rect = container.getBoundingClientRect();
        this.canvas.width = rect.width - 48;
        this.canvas.height = 150;
    }
    
    async toggleListening() {
        if (this.isListening) {
            this.stopListening();
        } else {
            await this.startListening();
        }
    }
    
    async startListening() {
        try {
            this.stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            });
            
            this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            
            this.analyser = this.audioContext.createAnalyser();
            this.analyser.fftSize = this.fftSize;
            this.analyser.smoothingTimeConstant = this.smoothingTimeConstant;
            this.analyser.minDecibels = this.minDecibels;
            this.analyser.maxDecibels = this.maxDecibels;
            
            this.microphone = this.audioContext.createMediaStreamSource(this.stream);
            this.microphone.connect(this.analyser);
            
            this.frequencyData = new Float32Array(this.analyser.frequencyBinCount);
            this.linearMagnitude = new Float32Array(this.analyser.frequencyBinCount);
            this.binSize = this.audioContext.sampleRate / this.fftSize;
            
            // Reset noise floor estimation
            this.noiseFloorBuffer = [];
            this.noiseFloor = -85;
            
            this.isListening = true;
            this.updateUI();
            this.analyze();
            
        } catch (error) {
            console.error('Error accessing microphone:', error);
            this.statusText.textContent = 'Microphone access denied';
        }
    }
    
    stopListening() {
        this.isListening = false;
        
        if (this.animationId) {
            cancelAnimationFrame(this.animationId);
            this.animationId = null;
        }
        
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }
        
        if (this.audioContext) {
            this.audioContext.close();
            this.audioContext = null;
        }
        
        this.resetStrings();
        this.updateUI();
        this.drawIdleSpectrum();
    }
    
    updateUI() {
        if (this.isListening) {
            this.startBtn.classList.add('listening');
            this.startBtn.querySelector('.btn-text').textContent = 'Stop Listening';
            this.startBtn.querySelector('.btn-icon').textContent = '◼';
            this.statusText.textContent = 'Listening for strings...';
            this.statusContainer.classList.add('listening');
        } else {
            this.startBtn.classList.remove('listening');
            this.startBtn.querySelector('.btn-text').textContent = 'Start Listening';
            this.startBtn.querySelector('.btn-icon').textContent = '◉';
            this.statusText.textContent = 'Waiting to start...';
            this.statusContainer.classList.remove('listening');
        }
    }
    
    resetStrings() {
        Object.values(this.stringElements).forEach(({ wrapper, cents, tuningNeedle }) => {
            wrapper.classList.remove('active', 'in-tune', 'flat', 'sharp');
            cents.textContent = '--';
            tuningNeedle.style.left = '50%';
        });
        
        for (let i = 1; i <= 6; i++) {
            this.stringStates[i] = {
                active: false,
                score: 0,
                detectedFreq: 0,
                cents: 0,
                smoothedCents: 0,
                centsBuffer: [],
                confidence: 0,
                holdFrames: 0
            };
        }
        this.lastAnalysisTime = 0;
    }
    
    // ========================================
    // CORE ALGORITHM: HPS + Template Matching with Subharmonic Verification
    // ========================================
    
    analyze() {
        if (!this.isListening) return;
        
        const now = performance.now();
        
        if (now - this.lastAnalysisTime >= this.analysisInterval) {
            this.lastAnalysisTime = now;
            
            // Get frequency spectrum
            this.analyser.getFloatFrequencyData(this.frequencyData);
            
            // Convert to linear magnitude for better interpolation
            this.computeLinearMagnitude();
            
            // Update adaptive noise floor
            this.updateNoiseFloor();
            
            // Analyze spectrum using HPS + template matching
            const detectedStrings = this.analyzeSpectrum();
            
            // Apply temporal stabilization with confidence weighting
            const stabilizedStrings = this.stabilizeDetection(detectedStrings);
            
            // Update visualization
            this.updateStringVisuals(stabilizedStrings);
            this.drawSpectrum(stabilizedStrings);
        }
        
        this.animationId = requestAnimationFrame(() => this.analyze());
    }
    
    /**
     * Convert dB to linear magnitude for accurate interpolation
     */
    computeLinearMagnitude() {
        for (let i = 0; i < this.frequencyData.length; i++) {
            // Convert dB to linear: 10^(dB/20)
            this.linearMagnitude[i] = Math.pow(10, this.frequencyData[i] / 20);
        }
    }
    
    /**
     * Adaptive noise floor estimation
     * Tracks the quieter parts of the spectrum to set a dynamic threshold
     */
    updateNoiseFloor() {
        // Sample energy in frequency ranges between strings (quiet zones)
        const quietZones = [
            [55, 70],    // Below E2
            [128, 135],  // Between A2 and D3
            [165, 180],  // Between D3 and G3
            [215, 230],  // Between G3 and B3
        ];
        
        let quietEnergy = 0;
        let count = 0;
        
        for (const [minF, maxF] of quietZones) {
            const minBin = Math.floor(minF / this.binSize);
            const maxBin = Math.ceil(maxF / this.binSize);
            
            for (let i = minBin; i <= maxBin && i < this.frequencyData.length; i++) {
                quietEnergy += this.frequencyData[i];
                count++;
            }
        }
        
        if (count > 0) {
            const avgQuietEnergy = quietEnergy / count;
            this.noiseFloorBuffer.push(avgQuietEnergy);
            
            if (this.noiseFloorBuffer.length > this.noiseFloorBufferSize) {
                this.noiseFloorBuffer.shift();
            }
            
            // Use the median of recent quiet zone measurements
            if (this.noiseFloorBuffer.length >= 5) {
                const sorted = [...this.noiseFloorBuffer].sort((a, b) => a - b);
                const median = sorted[Math.floor(sorted.length / 2)];
                // Noise floor is slightly above the quiet zone median
                this.noiseFloor = Math.max(-95, Math.min(-60, median + 5));
            }
        }
    }
    
    /**
     * Main analysis: HPS + Template matching with subharmonic verification
     * Returns array of detected strings with tuning info
     */
    analyzeSpectrum() {
        const detected = [];
        
        // Evaluate each string template
        for (const template of this.templates) {
            // Step 1: Compute HPS score (most reliable for fundamental detection)
            const hpsScore = this.computeHPSScore(template);
            
            // Step 2: Compute template correlation score (backup/validation)
            const templateScore = this.computeTemplateScore(template);
            
            // Step 3: Combined score with HPS weighted higher
            const combinedScore = hpsScore * 0.6 + templateScore * 0.4;
            
            // Step 4: Check if this could be a harmonic (subharmonic test)
            const isLikelyFundamental = this.verifyFundamental(template);
            
            // Step 5: If it passes tests, measure the fundamental
            const threshold = this.noiseFloor + (this.activationThreshold - this.noiseFloor) * 0.7;
            
            if (combinedScore > threshold && isLikelyFundamental) {
                const measurement = this.measureFundamental(template);
                
                if (measurement) {
                    // Compute confidence based on how far above threshold
                    const confidence = Math.min(1, (combinedScore - threshold) / 20);
                    
                    detected.push({
                        string: template.string,
                        note: template.note,
                        freq: template.fundamental,
                        detectedFreq: measurement.freq,
                        cents: measurement.cents,
                        score: combinedScore,
                        confidence: confidence
                    });
                }
            }
        }
        
        return detected;
    }
    
    /**
     * Harmonic Product Spectrum (HPS) - Gold standard for pitch detection
     * Multiply spectrum at f, 2f, 3f, 4f - true fundamental peaks align
     */
    computeHPSScore(template) {
        const fundamentalBin = Math.round(template.fundamental / this.binSize);
        
        // Search window around expected fundamental (±3% for tuning variation)
        const searchRadius = Math.ceil(template.fundamental * 0.03 / this.binSize);
        const minBin = Math.max(1, fundamentalBin - searchRadius);
        const maxBin = Math.min(this.frequencyData.length / this.hpsHarmonics - 1, fundamentalBin + searchRadius);
        
        let bestScore = this.noiseFloor;
        
        for (let bin = minBin; bin <= maxBin; bin++) {
            // Compute HPS: product of spectrum at harmonic positions
            let hpsProduct = 0;
            let validHarmonics = 0;
            
            for (let h = 1; h <= this.hpsHarmonics; h++) {
                const harmonicBin = bin * h;
                if (harmonicBin < this.frequencyData.length) {
                    // Use dB values (sum instead of product for numerical stability)
                    hpsProduct += this.frequencyData[harmonicBin];
                    validHarmonics++;
                }
            }
            
            if (validHarmonics > 0) {
                // Average across harmonics
                const score = hpsProduct / validHarmonics;
                if (score > bestScore) {
                    bestScore = score;
                }
            }
        }
        
        return bestScore;
    }
    
    /**
     * Compute how well the observed spectrum matches a string's harmonic template
     * Returns a score in dB (higher = better match)
     */
    computeTemplateScore(template) {
        let weightedSum = 0;
        let totalWeight = 0;
        
        for (const harmonic of template.harmonics) {
            const bin = Math.round(harmonic.freq / this.binSize);
            
            if (bin >= 0 && bin < this.frequencyData.length) {
                // Get energy at this harmonic's frequency (check adjacent bins too)
                let maxEnergy = this.frequencyData[bin];
                for (let offset = -1; offset <= 1; offset++) {
                    const adjBin = bin + offset;
                    if (adjBin >= 0 && adjBin < this.frequencyData.length) {
                        maxEnergy = Math.max(maxEnergy, this.frequencyData[adjBin]);
                    }
                }
                
                // Weight by expected harmonic strength
                weightedSum += maxEnergy * harmonic.weight;
                totalWeight += harmonic.weight;
            }
        }
        
        // Return weighted average energy
        return totalWeight > 0 ? weightedSum / totalWeight : this.noiseFloor;
    }
    
    /**
     * Subharmonic verification with amplitude comparison for polyphonic detection
     * The key insight: if both E2 and B3 are playing, B3's energy will be HIGHER
     * than expected from E2's 3rd harmonic alone
     */
    verifyFundamental(template) {
        // For low strings (E2, A2), always pass - they have no lower fundamentals to collide with
        if (template.string >= 5) {
            return true;
        }
        
        // Get energy at this string's fundamental frequency
        const fundBin = Math.round(template.fundamental / this.binSize);
        let fundamentalEnergy = this.noiseFloor;
        for (let offset = -2; offset <= 2; offset++) {
            const bin = fundBin + offset;
            if (bin >= 0 && bin < this.frequencyData.length) {
                fundamentalEnergy = Math.max(fundamentalEnergy, this.frequencyData[bin]);
            }
        }
        
        // Check each potential subharmonic
        for (const sub of template.subharmonics) {
            // Skip if subharmonic is below our detection range
            if (sub.freq < 50) continue;
            
            const subBin = Math.round(sub.freq / this.binSize);
            
            if (subBin >= 0 && subBin < this.frequencyData.length) {
                // Get energy at the subharmonic frequency
                let maxSubEnergy = this.noiseFloor;
                for (let offset = -2; offset <= 2; offset++) {
                    const adjacentBin = subBin + offset;
                    if (adjacentBin >= 0 && adjacentBin < this.frequencyData.length) {
                        maxSubEnergy = Math.max(maxSubEnergy, this.frequencyData[adjacentBin]);
                    }
                }
                
                // If strong energy at subharmonic, check if it's a real string
                if (maxSubEnergy > this.subharmonicThreshold) {
                    // Find if this subharmonic matches a lower string's fundamental
                    const lowerString = this.templates.find(t => 
                        t.string > template.string && // Lower string (higher number)
                        Math.abs(t.fundamental - sub.freq) < 10 // Within 10 Hz
                    );
                    
                    if (lowerString) {
                        // POLYPHONIC CHECK: Compare amplitudes
                        // If this were ONLY a harmonic, its energy should be ~12-18dB below fundamental
                        // (3rd harmonic typically 15dB down, 4th harmonic typically 18dB down)
                        const expectedHarmonicLevel = maxSubEnergy - (12 + (sub.divisor - 2) * 3);
                        
                        // If our fundamental energy is significantly ABOVE the expected harmonic level,
                        // then this string is actually being played (not just a harmonic)
                        const excessEnergy = fundamentalEnergy - expectedHarmonicLevel;
                        
                        // Need at least 6dB excess to confirm the string is really playing
                        if (excessEnergy < 6) {
                            // Energy matches expected harmonic - probably not a real fundamental
                            return false;
                        }
                        // Otherwise, excess energy means both strings are playing!
                    }
                }
            }
        }
        
        return true;
    }
    
    /**
     * Measure the fundamental frequency using only the safe range
     * (avoiding harmonic collision zones)
     */
    measureFundamental(template) {
        const [minFreq, maxFreq] = template.safeRange;
        const minBin = Math.floor(minFreq / this.binSize);
        const maxBin = Math.ceil(maxFreq / this.binSize);
        
        // Find peak in safe range
        let peakBin = minBin;
        let peakValue = this.frequencyData[minBin] || this.noiseFloor;
        
        for (let i = minBin; i <= maxBin && i < this.frequencyData.length; i++) {
            if (this.frequencyData[i] > peakValue) {
                peakValue = this.frequencyData[i];
                peakBin = i;
            }
        }
        
        // Check if peak is strong enough
        if (peakValue < this.activationThreshold) {
            return null;
        }
        
        // Refine frequency using parabolic interpolation
        const refinedFreq = this.parabolicInterpolation(peakBin);
        
        // Validate frequency is reasonable
        if (refinedFreq < minFreq * 0.9 || refinedFreq > maxFreq * 1.1) {
            return null;
        }
        
        // Calculate cents deviation from target
        const cents = this.calculateCents(refinedFreq, template.fundamental);
        
        return { freq: refinedFreq, cents };
    }
    
    /**
     * Parabolic interpolation using LINEAR magnitude for better accuracy
     * (Interpolating dB values introduces bias)
     */
    parabolicInterpolation(peakBin) {
        if (peakBin <= 0 || peakBin >= this.linearMagnitude.length - 1) {
            return peakBin * this.binSize;
        }
        
        // Use linear magnitude for interpolation (more accurate than dB)
        const y0 = this.linearMagnitude[peakBin - 1];
        const y1 = this.linearMagnitude[peakBin];
        const y2 = this.linearMagnitude[peakBin + 1];
        
        const denominator = 2 * (y0 - 2 * y1 + y2);
        if (Math.abs(denominator) < 1e-10) {
            return peakBin * this.binSize;
        }
        
        const d = (y0 - y2) / denominator;
        const refinedBin = peakBin + Math.max(-1, Math.min(1, d));
        
        return refinedBin * this.binSize;
    }
    
    /**
     * Calculate cents deviation: 1200 * log2(detected/target)
     */
    calculateCents(detected, target) {
        return Math.round(1200 * Math.log2(detected / target));
    }
    
    /**
     * Temporal stabilization with confidence-weighted smoothing
     * Strong detections update faster, weak detections slower
     */
    stabilizeDetection(detectedStrings) {
        const stabilized = [];
        
        // Create lookup of currently detected strings
        const detectedMap = {};
        for (const d of detectedStrings) {
            detectedMap[d.string] = d;
        }
        
        // Update each string's state
        for (let stringNum = 1; stringNum <= 6; stringNum++) {
            const state = this.stringStates[stringNum];
            const detected = detectedMap[stringNum];
            
            if (detected) {
                // String detected this frame
                // Confidence builds faster for strong signals
                const confidenceGain = 1 + (detected.confidence || 0.5);
                state.confidence = Math.min(state.confidence + confidenceGain, this.activationFrames + 5);
                state.holdFrames = this.holdTime;
                state.score = detected.score;
                state.detectedFreq = detected.detectedFreq;
                
                // Add to cents buffer with confidence weighting
                state.centsBuffer.push({
                    cents: detected.cents,
                    weight: detected.confidence || 0.5
                });
                if (state.centsBuffer.length > this.bufferSize) {
                    state.centsBuffer.shift();
                }
                
                // Compute weighted average cents
                let weightedSum = 0;
                let totalWeight = 0;
                for (const entry of state.centsBuffer) {
                    weightedSum += entry.cents * entry.weight;
                    totalWeight += entry.weight;
                }
                const avgCents = totalWeight > 0 ? weightedSum / totalWeight : detected.cents;
                
                // Adaptive smoothing: strong signals = faster update
                const smoothingRate = 0.2 + (detected.confidence || 0.5) * 0.3; // 0.2-0.5
                
                if (state.active) {
                    state.smoothedCents += smoothingRate * (avgCents - state.smoothedCents);
                } else {
                    state.smoothedCents = avgCents;
                }
                
                // Activate if confidence threshold reached
                if (state.confidence >= this.activationFrames) {
                    state.active = true;
                }
            } else {
                // String not detected - decay confidence
                state.confidence = Math.max(0, state.confidence - 0.7);
                state.holdFrames = Math.max(0, state.holdFrames - 1);
                
                if (state.holdFrames <= 0) {
                    state.active = false;
                    state.centsBuffer = [];
                }
            }
            
            // Add to output if active
            if (state.active) {
                const template = this.templates.find(t => t.string === stringNum);
                stabilized.push({
                    string: stringNum,
                    note: template.note,
                    freq: template.fundamental,
                    detectedFreq: state.detectedFreq,
                    cents: Math.round(state.smoothedCents),
                    score: state.score
                });
            }
        }
        
        return stabilized;
    }
    
    // ========================================
    // VISUALIZATION
    // ========================================
    
    updateStringVisuals(detectedStrings) {
        // Deactivate all strings first
        for (const stringNum in this.stringElements) {
            const elements = this.stringElements[stringNum];
            elements.wrapper.classList.remove('active', 'in-tune', 'flat', 'sharp');
        }
        
        // Update detected strings
        for (const detected of detectedStrings) {
            const elements = this.stringElements[detected.string];
            if (!elements) continue;
            
            elements.wrapper.classList.add('active');
            
            const cents = detected.cents;
            const absCents = Math.abs(cents);
            
            if (absCents <= 5) {
                elements.wrapper.classList.add('in-tune');
                elements.cents.textContent = '✓';
            } else if (cents < 0) {
                elements.wrapper.classList.add('flat');
                elements.cents.textContent = `${cents}¢`;
            } else {
                elements.wrapper.classList.add('sharp');
                elements.cents.textContent = `+${cents}¢`;
            }
            
            // Update needle position: map -50 to +50 cents to 0-100% position
            const clampedCents = Math.max(-50, Math.min(50, cents));
            const needlePosition = ((clampedCents + 50) / 100) * 100; // 0-100%
            elements.tuningNeedle.style.left = `${needlePosition}%`;
        }
        
        // Update status text
        if (detectedStrings.length === 0) {
            this.statusText.textContent = 'Listening for strings...';
        } else if (detectedStrings.length === 1) {
            this.statusText.textContent = `Monophonic: ${detectedStrings[0].note}`;
        } else {
            const notes = detectedStrings.map(s => s.note).join(', ');
            this.statusText.textContent = `Polyphonic: ${notes}`;
        }
    }
    
    drawIdleSpectrum() {
        const { width, height } = this.canvas;
        
        this.ctx.fillStyle = '#F2EDFC';
        this.ctx.fillRect(0, 0, width, height);
        this.drawGrid();
        
        this.ctx.fillStyle = '#9b8bc4';
        this.ctx.font = '14px "JetBrains Mono"';
        this.ctx.textAlign = 'center';
        this.ctx.fillText('Frequency spectrum will appear here', width / 2, height / 2);
    }
    
    drawSpectrum(detectedStrings) {
        const { width, height } = this.canvas;
        
        this.ctx.fillStyle = '#F2EDFC';
        this.ctx.fillRect(0, 0, width, height);
        this.drawGrid();
        
        // Frequency range for display
        const minFreq = 60;
        const maxFreq = 400;
        const freqRange = maxFreq - minFreq;
        
        // Draw spectrum
        const gradient = this.ctx.createLinearGradient(0, height, 0, 0);
        gradient.addColorStop(0, 'rgba(101, 31, 255, 0.15)');
        gradient.addColorStop(0.5, 'rgba(101, 31, 255, 0.4)');
        gradient.addColorStop(1, 'rgba(101, 31, 255, 0.8)');
        
        this.ctx.beginPath();
        this.ctx.moveTo(0, height);
        
        const minBin = Math.floor(minFreq / this.binSize);
        const maxBin = Math.ceil(maxFreq / this.binSize);
        
        for (let i = minBin; i <= maxBin && i < this.frequencyData.length; i++) {
            const freq = i * this.binSize;
            const x = ((freq - minFreq) / freqRange) * width;
            
            const db = this.frequencyData[i];
            const normalized = Math.max(0, (db - this.minDecibels) / (this.maxDecibels - this.minDecibels));
            const y = height - (normalized * height * 0.85);
            
            if (i === minBin) {
                this.ctx.moveTo(x, y);
            } else {
                this.ctx.lineTo(x, y);
            }
        }
        
        this.ctx.lineTo(width, height);
        this.ctx.closePath();
        this.ctx.fillStyle = gradient;
        this.ctx.fill();
        
        // Draw string target frequencies
        this.ctx.setLineDash([4, 4]);
        this.ctx.lineWidth = 1;
        
        for (const template of this.templates) {
            const x = ((template.fundamental - minFreq) / freqRange) * width;
            const isDetected = detectedStrings.some(d => d.string === template.string);
            
            this.ctx.strokeStyle = isDetected ? 'rgba(101, 31, 255, 0.8)' : 'rgba(155, 139, 196, 0.3)';
            this.ctx.beginPath();
            this.ctx.moveTo(x, 0);
            this.ctx.lineTo(x, height);
            this.ctx.stroke();
            
            this.ctx.fillStyle = isDetected ? '#651FFF' : '#9b8bc4';
            this.ctx.font = isDetected ? 'bold 11px "JetBrains Mono"' : '10px "JetBrains Mono"';
            this.ctx.textAlign = 'center';
            this.ctx.fillText(template.note, x, 15);
        }
        
        this.ctx.setLineDash([]);
        
        // Highlight detected frequencies
        for (const detected of detectedStrings) {
            const x = ((detected.detectedFreq - minFreq) / freqRange) * width;
            
            let color, colorRgba;
            if (Math.abs(detected.cents) <= 5) {
                color = '#651FFF';
                colorRgba = 'rgba(101, 31, 255, 0.3)';
            } else if (detected.cents < 0) {
                color = '#D04556';
                colorRgba = 'rgba(208, 69, 86, 0.3)';
            } else {
                color = '#651FFF';
                colorRgba = 'rgba(101, 31, 255, 0.3)';
            }
            
            // Glow effect (draw first, behind the dot)
            const glowGradient = this.ctx.createRadialGradient(x, height / 2, 0, x, height / 2, 40);
            glowGradient.addColorStop(0, colorRgba);
            glowGradient.addColorStop(1, 'rgba(242, 237, 252, 0)');
            this.ctx.fillStyle = glowGradient;
            this.ctx.fillRect(x - 40, 0, 80, height);
            
            // Draw dot on top
            this.ctx.fillStyle = color;
            this.ctx.beginPath();
            this.ctx.arc(x, 25, 4, 0, Math.PI * 2);
            this.ctx.fill();
        }
    }
    
    drawGrid() {
        const { width, height } = this.canvas;
        
        this.ctx.strokeStyle = 'rgba(101, 31, 255, 0.1)';
        this.ctx.lineWidth = 1;
        
        for (let i = 1; i < 5; i++) {
            const y = (height / 5) * i;
            this.ctx.beginPath();
            this.ctx.moveTo(0, y);
            this.ctx.lineTo(width, y);
            this.ctx.stroke();
        }
    }
}

// Initialize tuner when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    new GuitarTuner();
});
