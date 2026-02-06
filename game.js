// ---------------------------------------------------------------------------
//  Brick Breaker – a touch-friendly PWA game
// ---------------------------------------------------------------------------

(function () {
  "use strict";

  // ---- DOM refs -----------------------------------------------------------
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");
  const hudLives = document.getElementById("lives");
  const hudScore = document.getElementById("score");
  const hudLevel = document.getElementById("level");

  const startScreen = document.getElementById("start-screen");
  const gameoverScreen = document.getElementById("gameover-screen");
  const levelCompleteScreen = document.getElementById("levelcomplete-screen");
  const winScreen = document.getElementById("win-screen");
  const finalScoreEl = document.getElementById("final-score");
  const winScoreEl = document.getElementById("win-score");
  const nextLevelLabel = document.getElementById("next-level-label");

  // ---- Constants ----------------------------------------------------------
  const PADDLE_HEIGHT = 14;
  const PADDLE_RADIUS = 7;
  const BALL_RADIUS = 8;
  const BRICK_ROWS_MAX = 8;
  const BRICK_COLS = 8;
  const BRICK_PAD = 4;
  const BRICK_TOP_OFFSET = 40;
  const MIN_BOUNCE_ANGLE = Math.PI / 12; // prevent near-horizontal bounces
  const MAX_BALL_SPEED = 14;

  // ---- Palette ------------------------------------------------------------
  const ROW_COLORS = [
    "#ff4466", "#ff6644", "#ffaa22", "#ffdd22",
    "#88ff66", "#44ddff", "#6688ff", "#aa66ff",
  ];

  // ---- Game state ---------------------------------------------------------
  let W, H;               // canvas size
  let dpr;                // device pixel ratio
  let paddleW, paddleX;
  let ballX, ballY, ballDX, ballDY, ballSpeed;
  let bricks = [];        // 2D array [row][col] = { alive, color, x, y, w, h, hits }
  let score, lives, level;
  let ballLaunched;
  let animId;
  let running = false;
  let particles = [];

  // ---- Level definitions --------------------------------------------------
  //  Each level: { rows, speedMul, brickHits (array per row from top) }
  const LEVELS = [
    { rows: 4, speedMul: 1.0,  hitsPattern: [1,1,1,1] },
    { rows: 5, speedMul: 1.05, hitsPattern: [2,1,1,1,1] },
    { rows: 5, speedMul: 1.1,  hitsPattern: [2,2,1,1,1] },
    { rows: 6, speedMul: 1.15, hitsPattern: [2,2,2,1,1,1] },
    { rows: 6, speedMul: 1.2,  hitsPattern: [3,2,2,1,1,1] },
    { rows: 7, speedMul: 1.25, hitsPattern: [3,2,2,2,1,1,1] },
    { rows: 7, speedMul: 1.3,  hitsPattern: [3,3,2,2,1,1,1] },
    { rows: 8, speedMul: 1.35, hitsPattern: [3,3,2,2,2,1,1,1] },
  ];
  const TOTAL_LEVELS = LEVELS.length;

  // ---- Resize -------------------------------------------------------------
  function resize() {
    dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    W = rect.width;
    H = rect.height;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);

  // ---- Brick layout -------------------------------------------------------
  function buildBricks(lvl) {
    const def = LEVELS[lvl];
    const rows = def.rows;
    const brickW = (W - BRICK_PAD * (BRICK_COLS + 1)) / BRICK_COLS;
    const brickH = Math.min(22, (H * 0.30 - BRICK_TOP_OFFSET) / rows);
    bricks = [];
    for (let r = 0; r < rows; r++) {
      bricks[r] = [];
      for (let c = 0; c < BRICK_COLS; c++) {
        const x = BRICK_PAD + c * (brickW + BRICK_PAD);
        const y = BRICK_TOP_OFFSET + r * (brickH + BRICK_PAD);
        bricks[r][c] = {
          alive: true,
          color: ROW_COLORS[r % ROW_COLORS.length],
          x, y,
          w: brickW,
          h: brickH,
          maxHits: def.hitsPattern[r] || 1,
          hits: def.hitsPattern[r] || 1,
        };
      }
    }
  }

  // ---- Reset ball onto paddle ---------------------------------------------
  function resetBall() {
    ballLaunched = false;
    ballX = paddleX + paddleW / 2;
    ballY = H - 40 - PADDLE_HEIGHT - BALL_RADIUS - 2;
    ballDX = 0;
    ballDY = 0;
  }

  // ---- Init a level -------------------------------------------------------
  function initLevel(lvl) {
    level = lvl;
    hudLevel.textContent = lvl + 1;
    paddleW = Math.max(60, W * 0.22);
    paddleX = (W - paddleW) / 2;
    buildBricks(lvl);
    resetBall();
    ballSpeed = (4 + lvl * 0.3) * LEVELS[lvl].speedMul;
    particles = [];
  }

  // ---- Start game ---------------------------------------------------------
  function startGame() {
    score = 0;
    lives = 3;
    hudScore.textContent = score;
    hudLives.textContent = lives;
    initLevel(0);
    hideAll();
    running = true;
    if (animId) cancelAnimationFrame(animId);
    loop();
  }

  // ---- Screen helpers -----------------------------------------------------
  function hideAll() {
    startScreen.classList.add("hidden");
    gameoverScreen.classList.add("hidden");
    levelCompleteScreen.classList.add("hidden");
    winScreen.classList.add("hidden");
  }
  function showGameOver() {
    running = false;
    finalScoreEl.textContent = score;
    gameoverScreen.classList.remove("hidden");
  }
  function showLevelComplete() {
    running = false;
    nextLevelLabel.textContent = "Level " + (level + 2);
    levelCompleteScreen.classList.remove("hidden");
  }
  function showWin() {
    running = false;
    winScoreEl.textContent = score;
    winScreen.classList.remove("hidden");
  }

  // ---- Buttons ------------------------------------------------------------
  document.getElementById("btn-start").addEventListener("click", startGame);
  document.getElementById("btn-restart").addEventListener("click", startGame);
  document.getElementById("btn-win-restart").addEventListener("click", startGame);
  document.getElementById("btn-next").addEventListener("click", function () {
    hideAll();
    initLevel(level + 1);
    running = true;
    loop();
  });

  // ---- Touch / pointer input (move paddle) --------------------------------
  let touchActive = false;
  let touchStartScreenX = 0;
  let paddleAtTouchStart = 0;

  canvas.addEventListener("touchstart", function (e) {
    e.preventDefault();
    const t = e.touches[0];
    touchActive = true;
    touchStartScreenX = t.clientX;
    paddleAtTouchStart = paddleX;

    if (!ballLaunched && running) launchBall();
  }, { passive: false });

  canvas.addEventListener("touchmove", function (e) {
    e.preventDefault();
    if (!touchActive) return;
    const t = e.touches[0];
    const dx = t.clientX - touchStartScreenX;
    paddleX = Math.max(0, Math.min(W - paddleW, paddleAtTouchStart + dx));
    if (!ballLaunched) {
      ballX = paddleX + paddleW / 2;
    }
  }, { passive: false });

  canvas.addEventListener("touchend", function (e) {
    e.preventDefault();
    touchActive = false;
  }, { passive: false });

  // Mouse fallback (desktop testing)
  canvas.addEventListener("mousemove", function (e) {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    paddleX = Math.max(0, Math.min(W - paddleW, mx - paddleW / 2));
    if (!ballLaunched) {
      ballX = paddleX + paddleW / 2;
    }
  });
  canvas.addEventListener("click", function () {
    if (!ballLaunched && running) launchBall();
  });

  // ---- Launch ball --------------------------------------------------------
  function launchBall() {
    ballLaunched = true;
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.6;
    ballDX = Math.cos(angle) * ballSpeed;
    ballDY = Math.sin(angle) * ballSpeed;
  }

  // ---- Particles ----------------------------------------------------------
  function spawnParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1 + Math.random() * 3;
      particles.push({
        x, y,
        dx: Math.cos(angle) * speed,
        dy: Math.sin(angle) * speed,
        life: 1,
        decay: 0.02 + Math.random() * 0.03,
        color,
        radius: 2 + Math.random() * 3,
      });
    }
  }

  // ---- Collision helpers --------------------------------------------------
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function ballBrickCollision(b) {
    const closestX = clamp(ballX, b.x, b.x + b.w);
    const closestY = clamp(ballY, b.y, b.y + b.h);
    const dx = ballX - closestX;
    const dy = ballY - closestY;
    return dx * dx + dy * dy <= BALL_RADIUS * BALL_RADIUS;
  }

  // ---- Update -------------------------------------------------------------
  function update() {
    if (!ballLaunched) return;

    // Move ball
    ballX += ballDX;
    ballY += ballDY;

    // Wall collisions
    if (ballX - BALL_RADIUS <= 0) {
      ballX = BALL_RADIUS;
      ballDX = Math.abs(ballDX);
    }
    if (ballX + BALL_RADIUS >= W) {
      ballX = W - BALL_RADIUS;
      ballDX = -Math.abs(ballDX);
    }
    if (ballY - BALL_RADIUS <= 0) {
      ballY = BALL_RADIUS;
      ballDY = Math.abs(ballDY);
    }

    // Paddle collision
    const pTop = H - 40 - PADDLE_HEIGHT;
    if (
      ballDY > 0 &&
      ballY + BALL_RADIUS >= pTop &&
      ballY + BALL_RADIUS <= pTop + PADDLE_HEIGHT + 6 &&
      ballX >= paddleX - BALL_RADIUS &&
      ballX <= paddleX + paddleW + BALL_RADIUS
    ) {
      // Reflect angle based on where ball hit the paddle
      const hit = (ballX - paddleX) / paddleW; // 0..1
      const angle = -Math.PI + MIN_BOUNCE_ANGLE + hit * (Math.PI - 2 * MIN_BOUNCE_ANGLE);
      const speed = Math.min(MAX_BALL_SPEED, Math.sqrt(ballDX * ballDX + ballDY * ballDY) + 0.05);
      ballDX = Math.cos(angle) * speed;
      ballDY = Math.sin(angle) * speed;
      // ensure going up
      if (ballDY > 0) ballDY = -ballDY;
      ballY = pTop - BALL_RADIUS;
    }

    // Ball fell below screen
    if (ballY - BALL_RADIUS > H) {
      lives--;
      hudLives.textContent = lives;
      if (lives <= 0) {
        showGameOver();
        return;
      }
      resetBall();
      return;
    }

    // Brick collisions
    let bricksRemaining = 0;
    for (let r = 0; r < bricks.length; r++) {
      for (let c = 0; c < bricks[r].length; c++) {
        const b = bricks[r][c];
        if (!b.alive) continue;
        bricksRemaining++;
        if (!ballBrickCollision(b)) continue;

        b.hits--;
        if (b.hits <= 0) {
          b.alive = false;
          bricksRemaining--;
          score += 10 * (r + 1);
          hudScore.textContent = score;
          spawnParticles(b.x + b.w / 2, b.y + b.h / 2, b.color, 10);
        } else {
          spawnParticles(b.x + b.w / 2, b.y + b.h / 2, b.color, 4);
        }

        // Reflect ball
        const prevX = ballX - ballDX;
        const prevY = ballY - ballDY;
        const overlapLeft = (prevX >= b.x + b.w);
        const overlapRight = (prevX <= b.x);
        const overlapTop = (prevY >= b.y + b.h);
        const overlapBottom = (prevY <= b.y);

        if (overlapLeft || overlapRight) {
          ballDX = -ballDX;
        } else if (overlapTop || overlapBottom) {
          ballDY = -ballDY;
        } else {
          ballDY = -ballDY;
        }

        break; // one collision per frame
      }
    }

    // Level complete?
    if (bricksRemaining === 0) {
      if (level + 1 >= TOTAL_LEVELS) {
        showWin();
      } else {
        showLevelComplete();
      }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.dx;
      p.y += p.dy;
      p.life -= p.decay;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }

  // ---- Draw ---------------------------------------------------------------
  function draw() {
    ctx.clearRect(0, 0, W, H);

    // Bricks
    for (let r = 0; r < bricks.length; r++) {
      for (let c = 0; c < bricks[r].length; c++) {
        const b = bricks[r][c];
        if (!b.alive) continue;
        ctx.fillStyle = b.color;
        ctx.globalAlpha = 0.4 + 0.6 * (b.hits / b.maxHits);
        roundRect(ctx, b.x, b.y, b.w, b.h, 4);
        ctx.fill();
        ctx.globalAlpha = 1;

        // hit indicator for multi-hit bricks
        if (b.maxHits > 1 && b.hits > 0) {
          ctx.fillStyle = "#fff";
          ctx.font = "bold 11px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(b.hits, b.x + b.w / 2, b.y + b.h / 2);
        }
      }
    }

    // Paddle
    const pTop = H - 40 - PADDLE_HEIGHT;
    ctx.fillStyle = "#fff";
    roundRect(ctx, paddleX, pTop, paddleW, PADDLE_HEIGHT, PADDLE_RADIUS);
    ctx.fill();

    // Ball
    ctx.beginPath();
    ctx.arc(ballX, ballY, BALL_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();

    // Ball glow
    ctx.save();
    ctx.globalAlpha = 0.3;
    ctx.beginPath();
    ctx.arc(ballX, ballY, BALL_RADIUS * 2.5, 0, Math.PI * 2);
    const grad = ctx.createRadialGradient(ballX, ballY, BALL_RADIUS * 0.5, ballX, ballY, BALL_RADIUS * 2.5);
    grad.addColorStop(0, "#fff");
    grad.addColorStop(1, "transparent");
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // ---- Game loop ----------------------------------------------------------
  function loop() {
    if (!running) return;
    update();
    if (!running) { draw(); return; } // final frame after game over / level complete
    draw();
    animId = requestAnimationFrame(loop);
  }

  // ---- Boot ---------------------------------------------------------------
  resize();
})();
