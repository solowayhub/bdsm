(function () {
  var audio = document.getElementById('audioPlayer');
  var playBtn = document.getElementById('playBtn');
  var muteBtn = document.getElementById('muteBtn');
  var seekBar = document.getElementById('seekBar');
  var currentTimeEl = document.getElementById('currentTime');
  var durationEl = document.getElementById('duration');
  var canvas = document.getElementById('waveCanvas');
  var ctx = canvas.getContext('2d');

  var audioCtx = null;
  var analyser = null;
  var freqData = null;
  var isPlaying = false;
  var isSeeking = false;
  var phase = 0;
  var smoothAmp = 0.14;

  var THEMES = {
    champagne: ['#f59e0b', '#fbbf24', '#fde68a'],
    crimson: ['#e11d48', '#f43f5e', '#fb7185'],
    emerald: ['#059669', '#10b981', '#2dd4bf'],
    default: ['#8b5cf6', '#6366f1', '#38bdf8']
  };
  var activeTheme = THEMES[document.body.getAttribute('data-theme')] || THEMES.default;

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function updateSeekFill() {
    var pct = Number(seekBar.value) || 0;
    seekBar.style.background =
      'linear-gradient(90deg, ' + activeTheme[0] + ' 0%, ' + activeTheme[2] + ' ' + pct + '%, rgba(255,255,255,0.12) ' + pct + '%)';
  }

  function initAudioContext() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(function () {});
      }
      return;
    }

    var AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    try {
      audioCtx = new AudioContextClass();
      var source = audioCtx.createMediaElementSource(audio);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.82;
      source.connect(analyser);
      analyser.connect(audioCtx.destination);
      freqData = new Uint8Array(analyser.frequencyBinCount);
    } catch (e) {
      analyser = null;
    }
  }

  function setPlayingState(playing) {
    isPlaying = playing;
    document.body.classList.toggle('is-playing', playing);
    playBtn.setAttribute('aria-label', playing ? 'Пауза' : 'Воспроизвести');
  }

  function togglePlay() {
    initAudioContext();
    if (audio.paused) {
      audio.play().then(function () {
        setPlayingState(true);
      }).catch(function () {
        setPlayingState(false);
      });
    } else {
      audio.pause();
      setPlayingState(false);
    }
  }

  playBtn.addEventListener('click', togglePlay);

  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      togglePlay();
    }
  });

  muteBtn.addEventListener('click', function () {
    audio.muted = !audio.muted;
    muteBtn.classList.toggle('is-muted', audio.muted);
    muteBtn.setAttribute('aria-label', audio.muted ? 'Включить звук' : 'Выключить звук');
  });

  audio.addEventListener('loadedmetadata', function () {
    durationEl.textContent = formatTime(audio.duration);
  });

  seekBar.step = 'any';

  audio.addEventListener('timeupdate', function () {
    if (!isPlaying) syncProgressUI();
  });

  audio.addEventListener('ended', function () {
    setPlayingState(false);
    lastDisplayedSec = -1;
    seekBar.value = 0;
    currentTimeEl.textContent = '0:00';
    updateSeekFill();
  });

  seekBar.addEventListener('input', function () {
    isSeeking = true;
    updateSeekFill();
    if (audio.duration > 0) {
      currentTimeEl.textContent = formatTime((seekBar.value / 100) * audio.duration);
    }
  });

  seekBar.addEventListener('change', function () {
    if (audio.duration > 0) {
      audio.currentTime = (seekBar.value / 100) * audio.duration;
    }
    isSeeking = false;
  });

  /* Canvas resizing for crisp Retina rendering */
  function resizeCanvas() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  var BAR_COUNT = 32;
  var barLevels = new Array(BAR_COUNT);
  for (var b = 0; b < BAR_COUNT; b++) {
    barLevels[b] = 0.08;
  }

  var lastTime = performance.now();
  var lastDisplayedSec = -1;

  function getBarTarget(index) {
    var norm = index / (BAR_COUNT - 1);
    var shape = 0.32 + 0.68 * Math.sin(norm * Math.PI);

    if (!isPlaying) {
      var idleWave = 0.07 + 0.03 * Math.sin(phase * 1.2 + index * 0.4);
      return idleWave * shape;
    }

    var freqEnergy = 0;
    if (analyser && freqData) {
      var distFromCenter = Math.abs(norm - 0.5) * 2;
      var binIndex = Math.min(freqData.length - 1, Math.floor(distFromCenter * 20));
      freqEnergy = freqData[binIndex] / 255;
    }

    // Smooth speech-like cadence
    var speechMod =
      0.46 +
      0.26 * Math.sin(phase * 2.1 + index * 0.55) +
      0.18 * Math.cos(phase * 3.4 - index * 0.75);
    var combined = Math.max(freqEnergy * 1.05, speechMod * 0.7);
    return Math.max(0.1, Math.min(1.0, combined * shape));
  }

  function syncProgressUI() {
    if (isSeeking || !(audio.duration > 0)) return;
    var pct = Math.min(100, Math.max(0, (audio.currentTime / audio.duration) * 100));
    seekBar.value = pct;
    updateSeekFill();

    var wholeSec = Math.floor(audio.currentTime);
    if (wholeSec !== lastDisplayedSec) {
      lastDisplayedSec = wholeSec;
      currentTimeEl.textContent = formatTime(audio.currentTime);
    }
  }

  function render(now) {
    var dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    var rect = canvas.getBoundingClientRect();
    var w = rect.width;
    var h = rect.height;

    ctx.clearRect(0, 0, w, h);

    // Frame-rate independent phase advance
    phase += dt * (isPlaying ? 2.6 : 1.1);

    if (isPlaying && analyser && freqData) {
      analyser.getByteFrequencyData(freqData);
    }

    syncProgressUI();

    var paddingX = Math.max(18, w * 0.06);
    var usableW = w - paddingX * 2;
    var step = usableW / BAR_COUNT;
    var barWidth = Math.max(3, Math.min(6, step * 0.52));
    var maxBarHeight = h * 0.74;
    var minBarHeight = Math.max(4, barWidth);
    var centerY = h / 2;

    var grad = ctx.createLinearGradient(paddingX, 0, w - paddingX, 0);
    grad.addColorStop(0, activeTheme[0]);
    grad.addColorStop(0.5, activeTheme[1]);
    grad.addColorStop(1, activeTheme[2]);

    ctx.fillStyle = grad;
    ctx.globalAlpha = isPlaying ? 0.92 : 0.48;

    var lerp = 1 - Math.exp(-(isPlaying ? 10 : 5) * dt);

    for (var i = 0; i < BAR_COUNT; i++) {
      var target = getBarTarget(i);
      barLevels[i] += (target - barLevels[i]) * lerp;

      var barH = Math.max(minBarHeight, barLevels[i] * maxBarHeight);
      var x = paddingX + i * step + (step - barWidth) / 2;
      var y = centerY - barH / 2;
      var radius = barWidth / 2;

      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(x, y, barWidth, barH, radius);
      } else {
        ctx.rect(x, y, barWidth, barH);
      }
      ctx.fill();
    }

    requestAnimationFrame(render);
  }

  updateSeekFill();
  requestAnimationFrame(render);
})();
