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

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function updateSeekFill() {
    var pct = Number(seekBar.value) || 0;
    seekBar.style.background =
      'linear-gradient(90deg, #8b5cf6 0%, #38bdf8 ' + pct + '%, rgba(255,255,255,0.12) ' + pct + '%)';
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

  audio.addEventListener('timeupdate', function () {
    if (isSeeking) return;
    currentTimeEl.textContent = formatTime(audio.currentTime);
    if (audio.duration > 0) {
      seekBar.value = (audio.currentTime / audio.duration) * 100;
      updateSeekFill();
    }
  });

  audio.addEventListener('ended', function () {
    setPlayingState(false);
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

  function getBarTarget(index) {
    var norm = index / (BAR_COUNT - 1);
    // Voice-like center emphasis (tapered at edges)
    var shape = 0.35 + 0.65 * Math.sin(norm * Math.PI);

    if (!isPlaying) {
      var idleWave = 0.06 + 0.04 * Math.sin(phase * 1.4 + index * 0.45);
      return idleWave * shape;
    }

    var freqEnergy = 0;
    if (analyser && freqData) {
      analyser.getByteFrequencyData(freqData);
      // Map bar index symmetrically from center outward or across low-mid speech bins
      var distFromCenter = Math.abs(norm - 0.5) * 2;
      var binIndex = Math.min(freqData.length - 1, Math.floor(distFromCenter * 24));
      freqEnergy = freqData[binIndex] / 255;
    }

    // Speech-like organic cadence combined with audio frequency energy
    var speechMod =
      0.5 +
      0.28 * Math.sin(phase * 3.1 + index * 0.65) +
      0.22 * Math.cos(phase * 5.2 - index * 0.9);
    var combined = Math.max(freqEnergy * 1.15, speechMod * 0.72);
    return Math.max(0.1, Math.min(1.0, combined * shape));
  }

  function render() {
    var rect = canvas.getBoundingClientRect();
    var w = rect.width;
    var h = rect.height;

    ctx.clearRect(0, 0, w, h);

    phase += isPlaying ? 0.07 : 0.025;

    var paddingX = Math.max(18, w * 0.06);
    var usableW = w - paddingX * 2;
    var step = usableW / BAR_COUNT;
    var barWidth = Math.max(3, Math.min(6, step * 0.52));
    var maxBarHeight = h * 0.76;
    var minBarHeight = Math.max(4, barWidth);
    var centerY = h / 2;

    var grad = ctx.createLinearGradient(paddingX, 0, w - paddingX, 0);
    grad.addColorStop(0, '#8b5cf6');
    grad.addColorStop(0.5, '#6366f1');
    grad.addColorStop(1, '#38bdf8');

    ctx.save();
    ctx.fillStyle = grad;
    if (isPlaying) {
      ctx.shadowColor = 'rgba(99, 102, 241, 0.45)';
      ctx.shadowBlur = 12;
    }

    for (var i = 0; i < BAR_COUNT; i++) {
      var target = getBarTarget(i);
      barLevels[i] += (target - barLevels[i]) * (isPlaying ? 0.24 : 0.1);

      var barH = Math.max(minBarHeight, barLevels[i] * maxBarHeight);
      var x = paddingX + i * step + (step - barWidth) / 2;
      var y = centerY - barH / 2;
      var radius = barWidth / 2;

      ctx.globalAlpha = isPlaying ? 0.92 : 0.5;
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(x, y, barWidth, barH, radius);
      } else {
        ctx.rect(x, y, barWidth, barH);
      }
      ctx.fill();
    }
    ctx.restore();

    requestAnimationFrame(render);
  }

  updateSeekFill();
  requestAnimationFrame(render);
})();
