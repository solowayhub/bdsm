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

  function getAudioEnergy() {
    if (!isPlaying) return 0.14;
    if (analyser && freqData) {
      analyser.getByteFrequencyData(freqData);
      var sum = 0;
      var count = Math.min(freqData.length, 32);
      for (var i = 0; i < count; i++) {
        sum += freqData[i];
      }
      var avg = sum / (count * 255);
      return Math.max(0.45, Math.min(1.0, 0.42 + avg * 1.15));
    }
    return 0.78;
  }

  function drawWaveLayer(width, height, amp, freq, speedOffset, color, lineWidth, alpha) {
    var centerY = height / 2;
    ctx.save();
    ctx.beginPath();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';

    var steps = 90;
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      var x = t * width;
      // Taper edges smoothly to 0 at left and right borders
      var envelope = Math.sin(t * Math.PI);
      var y =
        centerY +
        Math.sin(t * Math.PI * freq + phase * speedOffset) *
          amp *
          envelope *
          (0.65 + 0.35 * Math.cos(t * Math.PI * 2 - phase * 0.7));

      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  function render() {
    var rect = canvas.getBoundingClientRect();
    var w = rect.width;
    var h = rect.height;

    ctx.clearRect(0, 0, w, h);

    var targetAmp = getAudioEnergy();
    smoothAmp += (targetAmp - smoothAmp) * 0.08;
    phase += isPlaying ? 0.065 : 0.018;

    var maxWaveHeight = h * 0.38 * smoothAmp;

    var grad1 = ctx.createLinearGradient(0, 0, w, 0);
    grad1.addColorStop(0, '#8b5cf6');
    grad1.addColorStop(0.5, '#6366f1');
    grad1.addColorStop(1, '#38bdf8');

    var grad2 = ctx.createLinearGradient(0, 0, w, 0);
    grad2.addColorStop(0, '#ec4899');
    grad2.addColorStop(0.5, '#8b5cf6');
    grad2.addColorStop(1, '#38bdf8');

    // Subtle center baseline
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(16, h / 2);
    ctx.lineTo(w - 16, h / 2);
    ctx.stroke();
    ctx.restore();

    // Layered animated sound waves
    drawWaveLayer(w, h, maxWaveHeight * 0.65, 3.2, 1.35, grad2, 2, 0.45);
    drawWaveLayer(w, h, maxWaveHeight * 0.85, 2.4, -0.95, '#38bdf8', 2.2, 0.55);
    drawWaveLayer(w, h, maxWaveHeight, 4.0, 1.0, grad1, 3, 0.95);

    requestAnimationFrame(render);
  }

  updateSeekFill();
  requestAnimationFrame(render);
})();
