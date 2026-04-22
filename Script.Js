(function(){
    "use strict";

    // ==========  CANVAS & GLOBALS ==========
    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d');
    const W = canvas.width = 960;
    const H = canvas.height = 640;

    // ==========  AUDIO ENGINE (Web Audio + HTML5 fallback) ==========
    // We generate synthetic high-quality sound effects and background music using Web Audio API.
    // This ensures no external files needed, but sounds are rich and responsive.
    let audioCtx = null;
    let musicGain = null;
    let sfxGain = null;
    let musicOsc = null;
    let musicInterval = null;
    let musicEnabled = true;
    let sfxEnabled = true;

    function initAudio() {
      if (audioCtx) return;
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      musicGain = audioCtx.createGain();
      sfxGain = audioCtx.createGain();
      musicGain.gain.value = musicEnabled ? 0.32 : 0;
      sfxGain.gain.value = sfxEnabled ? 0.65 : 0;
      musicGain.connect(audioCtx.destination);
      sfxGain.connect(audioCtx.destination);
    }

    // simple synth note (for effects)
    function playTone(freq, duration, type = 'sine', volume = 0.5, delay = 0) {
      if (!sfxEnabled || !audioCtx) return;
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.value = volume;
      osc.connect(gain);
      gain.connect(sfxGain);
      osc.start(now + delay);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + duration);
      osc.stop(now + delay + duration);
    }

    // short blip
    function sfxBallBounce() {
      playTone(880, 0.07, 'triangle', 0.25);
    }
    function sfxBrickBreak(hp = 1) {
      const base = 300 + hp * 80;
      playTone(base, 0.12, 'sawtooth', 0.4);
      setTimeout(() => playTone(base - 50, 0.1, 'sawtooth', 0.3), 15);
    }
    function sfxPowerUp() {
      playTone(620, 0.2, 'sine', 0.55);
      setTimeout(() => playTone(840, 0.18, 'square', 0.45), 40);
    }
    function sfxLoseLife() {
      playTone(180, 0.5, 'sawtooth', 0.6);
    }
    function sfxGameOver() {
      playTone(140, 0.8, 'sawtooth', 0.7);
      setTimeout(() => playTone(100, 1.0, 'sawtooth', 0.5), 200);
    }
    function sfxWin() {
      [523, 659, 784, 1046].forEach((f, i) => playTone(f, 0.4, 'sine', 0.5, i * 0.12));
    }
    function sfxLevelClear() {
      playTone(660, 0.25, 'square', 0.5);
      setTimeout(() => playTone(880, 0.3, 'square', 0.5), 80);
    }
    function sfxLaser() {
      playTone(1800, 0.09, 'sawtooth', 0.2);
    }
    function sfxClick() {
      playTone(1200, 0.05, 'sine', 0.2);
    }

    // Background music: chill arpeggio style synth loop
    let musicLoopActive = false;
    function startBackgroundMusic() {
      if (!audioCtx) initAudio();
      if (!musicEnabled || musicLoopActive) return;
      musicLoopActive = true;
      const notes = [130.81, 155.56, 196.00, 261.63, 155.56, 130.81];
      let idx = 0;
      function playNext() {
        if (!musicEnabled || !musicLoopActive || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = notes[idx % notes.length];
        gainNode.gain.value = 0.22;
        osc.connect(gainNode);
        gainNode.connect(musicGain);
        osc.start();
        gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
        osc.stop(now + 0.45);
        idx = (idx + 1) % notes.length;
        musicInterval = setTimeout(playNext, 380);
      }
      playNext();
    }
    function stopBackgroundMusic() {
      if (musicInterval) clearTimeout(musicInterval);
      musicLoopActive = false;
    }
    function toggleMusic() {
      musicEnabled = !musicEnabled;
      if (musicGain) musicGain.gain.value = musicEnabled ? 0.32 : 0;
      if (musicEnabled && (state === S.PLAYING || state === S.MENU)) startBackgroundMusic();
      else if (!musicEnabled) stopBackgroundMusic();
      document.getElementById('muteMusicBtn').classList.toggle('muted', !musicEnabled);
    }
    function toggleSfx() {
      sfxEnabled = !sfxEnabled;
      if (sfxGain) sfxGain.gain.value = sfxEnabled ? 0.65 : 0;
      document.getElementById('muteSfxBtn').classList.toggle('muted', !sfxEnabled);
      if (sfxEnabled) playTone(880, 0.07, 'sine', 0.3);
    }

    // ========== GAME STATES ==========
    const S = { MENU:0, PLAYING:1, PAUSED:2, LEVEL_END:3, GAME_OVER:4, WIN:5 };
    let state = S.MENU;
    let score = 0, level = 1, lives = 3, combo = 0;
    let highScore = localStorage.getItem('bwHS') ? parseInt(localStorage.getItem('bwHS')) : 0;
    const MAX_LEVELS = 30;

    // ========== GAME OBJECTS ==========
    let bricks = [];
    let balls = [];
    let powerups = [];
    let lasers = [];
    let particles = [];

    // Paddle
    let paddle = { x: (W-130)/2, y: H-52, w: 130, h: 16, baseW: 130, speed: 9 };
    // Power-up timers
    let activeWide = 0, activeSlow = 0, activeLaser = 0, shieldActive = false, shieldTimer = 0;
    let laserCooldown = 0;

    const PU_TYPES = ['WIDE','MULTI','SLOW','LASER','LIFE','SHIELD'];
    const PU_COLOR = { WIDE:'#00bcd4', MULTI:'#4caf50', SLOW:'#ffeb3b', LASER:'#f44336', LIFE:'#e91e63', SHIELD:'#9c27b0' };
    const PU_ICON = { WIDE:'⟺', MULTI:'⊕', SLOW:'⏱', LASER:'⚡', LIFE:'♥', SHIELD:'🛡' };

    // bricks layout config
    const COLS = 12, ROWS = 7;
    const BW = (W - 70) / COLS;
    const BH = 20;
    const BX = 35, BY = 74;

    function clamp(v, mn, mx) { return Math.min(mx, Math.max(mn, v)); }

    // ========== LEVEL GENERATOR ==========
    function generateLevel(lev) {
      const tier = Math.min(4, Math.floor((lev-1)/6));
      const pattern = (lev-1) % 6;
      bricks = [];
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          let hp = 0;
          const cx = COLS/2 - 0.5, cy = ROWS/2 - 0.5;
          if (pattern === 0 && r <= 2+tier) hp = 1 + Math.floor(r*(tier+1)/4);
          else if (pattern === 1 && (r+c)%2===0 && r < 4+tier) hp = 1 + tier;
          else if (pattern === 2) { const d = Math.abs(c-cx)+Math.abs(r-cy); if (d < 4+tier) hp = Math.max(1, Math.ceil(d/1.6)); }
          else if (pattern === 3 && (c===Math.round(cx) || r===Math.round(cy) || Math.abs(c-cx)===Math.abs(r-cy)) && r<ROWS-1) hp = 1+tier;
          else if (pattern === 4 && (r===0 || r===ROWS-1 || c===0 || c===COLS-1)) hp = 2+tier;
          else if (pattern === 5 && Math.random() < 0.5 + tier*0.08) hp = 1 + (Math.random() < 0.6 ? 0 : tier);
          if (hp > 0) {
            hp = Math.min(hp, 6);
            let special = null;
            if (Math.random() < 0.04 + tier*0.008) special = 'BOMB';
            else if (Math.random() < 0.07 + tier*0.01) special = 'POWER';
            bricks.push({ x: BX + c*BW, y: BY + r*(BH+3), w: BW-3, h: BH-2, hp, maxHp: hp, special, flash: 0 });
          }
        }
      }
      if (bricks.length === 0) for(let i=0;i<18;i++) bricks.push({ x: BX + (i%COLS)*BW, y: BY+Math.floor(i/COLS)*(BH+3), w: BW-3, h: BH-2, hp:1, maxHp:1, special:null, flash:0 });
    }

    // ball helpers
    function createBall(stuck=true) {
      return { x: paddle.x + paddle.w/2, y: paddle.y-12, r: 7.5, vx: 5.2, vy: -5.2, stuck, trail: [] };
    }
    function resetBalls() { balls = [createBall(true)]; }
    function releaseStuck() { balls.forEach(b => { if(b.stuck) { b.stuck=false; sfxBallBounce(); } }); }

    // collision circle vs AABB
    function collideRectCircle(brick, ball) {
      let nx = Math.max(brick.x, Math.min(ball.x, brick.x+brick.w));
      let ny = Math.max(brick.y, Math.min(ball.y, brick.y+brick.h));
      let dx = ball.x - nx, dy = ball.y - ny;
      if (dx*dx + dy*dy >= ball.r*ball.r) return null;
      return Math.abs(dx) < Math.abs(dy) ? 'y' : 'x';
    }

    function hitBrick(brick, ballIdx) {
      brick.hp--;
      brick.flash = 0.18;
      combo++;
      let addScore = 10 * combo * brick.maxHp;
      score += addScore;
      if (brick.hp <= 0) {
        sfxBrickBreak(brick.maxHp);
        // particle burst
        for(let i=0;i<12;i++) particles.push({ x: brick.x+brick.w/2, y: brick.y+brick.h/2, vx: (Math.random()-0.5)*6, vy: (Math.random()-0.5)*5-2, life:1, decay:0.02, col: `hsl(${30+brick.maxHp*20},80%,60%)` });
        // bomb special
        if (brick.special === 'BOMB') {
          bricks.forEach(b => { if(!b.dead && Math.abs(b.x - brick.x) < BW*2.2 && Math.abs(b.y - brick.y) < (BH+4)*2.2) { b.hp = 0; } });
        }
        let drop = (brick.special === 'POWER') ? 1 : (Math.random() < 0.08 ? 1 : 0);
        if(drop) {
          let type = PU_TYPES[Math.floor(Math.random()*PU_TYPES.length)];
          powerups.push({ x: brick.x+brick.w/2, y: brick.y, vy: 2.8, type, w: 32, h: 18 });
        }
        brick.dead = true;
      } else {
        sfxBallBounce();
      }
      // screen shake
    }
    
    function collectPowerup(type) {
      sfxPowerUp();
      switch(type){
        case 'WIDE': activeWide = 10; paddle.w = paddle.baseW * 1.7; break;
        case 'MULTI': 
          for(let i=0;i<2;i++){ let nb=createBall(false); nb.vx=(Math.random()-0.5)*9; nb.vy=-5.5; nb.x=paddle.x+paddle.w/2; balls.push(nb); } break;
        case 'SLOW': activeSlow = 9; balls.forEach(b=>{ let sp=Math.hypot(b.vx,b.vy); let factor=0.55; b.vx*=factor; b.vy*=factor; }); break;
        case 'LASER': activeLaser = 9; break;
        case 'LIFE': lives = Math.min(lives+1, 5); break;
        case 'SHIELD': shieldActive = true; shieldTimer = 12; break;
      }
    }

    // update & draw loop
    let lastTimestamp = 0;
    let frameDt = 1/60;

    function updateGame(dt) {
      if(state !== S.PLAYING) return;
      // timers
      if(activeWide > 0) { activeWide -= dt; if(activeWide<=0) { paddle.w = paddle.baseW; activeWide=0; } }
      if(activeSlow > 0) { activeSlow -= dt; }
      if(activeLaser > 0) { activeLaser -= dt; laserCooldown += dt; if(laserCooldown > 0.45 && activeLaser>0) { laserCooldown=0; lasers.push({ x:paddle.x+8, y:paddle.y, w:4, h:14, vy:-12 }); lasers.push({ x:paddle.x+paddle.w-12, y:paddle.y, w:4, h:14, vy:-12 }); sfxLaser(); } }
      if(shieldActive) { shieldTimer -= dt; if(shieldTimer<=0) { shieldActive=false; } }
      
      // paddle keyboard (arrow keys)
      if(keys.ArrowLeft) paddle.x = clamp(paddle.x - paddle.speed, 0, W-paddle.w);
      if(keys.ArrowRight) paddle.x = clamp(paddle.x + paddle.speed, 0, W-paddle.w);
      
      // lasers update
      for(let i=0;i<lasers.length;i++){
        lasers[i].y += lasers[i].vy;
        if(lasers[i].y < 0) { lasers.splice(i,1); i--; continue; }
        let hit = false;
        for(let b of bricks) {
          if(b.dead) continue;
          if(lasers[i].x < b.x+b.w && lasers[i].x+lasers[i].w > b.x && lasers[i].y < b.y+b.h && lasers[i].y+lasers[i].h > b.y){
            hitBrick(b); hit=true; break;
          }
        }
        if(hit) { lasers.splice(i,1); i--; }
      }
      
      // balls update
      for(let i=0;i<balls.length;i++){
        let ball = balls[i];
        if(ball.stuck){
          ball.x = paddle.x + paddle.w/2;
          ball.y = paddle.y - ball.r - 2;
          continue;
        }
        ball.x += ball.vx; ball.y += ball.vy;
        // trail effect
        ball.trail.unshift({x:ball.x,y:ball.y,life:1});
        if(ball.trail.length>12) ball.trail.pop();
        ball.trail.forEach(t=>t.life-=0.07);
        // walls
        if(ball.x-ball.r<0) { ball.x=ball.r; ball.vx=Math.abs(ball.vx); sfxBallBounce(); }
        if(ball.x+ball.r>W) { ball.x=W-ball.r; ball.vx=-Math.abs(ball.vx); sfxBallBounce(); }
        if(ball.y-ball.r<0) { ball.y=ball.r; ball.vy=Math.abs(ball.vy); sfxBallBounce(); }
        
        // bottom loss or shield
        if(ball.y+ball.r > H){
          if(shieldActive){ ball.y = H - ball.r - 5; ball.vy = -Math.abs(ball.vy); shieldActive=false; shieldTimer=0; }
          else { balls.splice(i,1); i--; if(balls.length===0){ lives--; combo=0; sfxLoseLife(); if(lives<=0){ state=S.GAME_OVER; sfxGameOver(); saveHighScore(); } else { resetBalls(); } } continue; }
        }
        
        // paddle collision
        if(ball.vy>0 && ball.y+ball.r >= paddle.y && ball.y-ball.r <= paddle.y+paddle.h && ball.x >= paddle.x && ball.x <= paddle.x+paddle.w){
          let hitpos = (ball.x - (paddle.x+paddle.w/2)) / (paddle.w/2);
          let angle = hitpos * (Math.PI/2.6);
          let spd = Math.hypot(ball.vx, ball.vy);
          ball.vx = spd * Math.sin(angle);
          ball.vy = -Math.abs(spd * Math.cos(angle));
          ball.y = paddle.y - ball.r;
          sfxBallBounce();
        }
        
        // brick collisions
        for(let j=0;j<bricks.length;j++){
          let brick = bricks[j];
          if(brick.dead) continue;
          let side = collideRectCircle(brick, ball);
          if(side){
            if(side==='x') ball.vx *= -1; else ball.vy *= -1;
            hitBrick(brick, i);
            break;
          }
        }
      }
      bricks = bricks.filter(b=>!b.dead);
      
      // powerups update
      for(let i=0;i<powerups.length;i++){
        let p = powerups[i];
        p.y += p.vy;
        if(p.y+p.h >= paddle.y && p.y <= paddle.y+paddle.h && p.x >= paddle.x && p.x <= paddle.x+paddle.w){
          collectPowerup(p.type); powerups.splice(i,1); i--;
        } else if(p.y > H) powerups.splice(i,1);
      }
      
      // particles
      for(let i=0;i<particles.length;i++){
        particles[i].x+=particles[i].vx; particles[i].y+=particles[i].vy;
        particles[i].vy+=0.12;
        particles[i].life-=particles[i].decay;
        if(particles[i].life<=0) particles.splice(i,1);
      }
      
      // level clear
      if(bricks.length===0){
        state = S.LEVEL_END;
        sfxLevelClear();
        saveHighScore();
        setTimeout(()=>{
          level++;
          if(level>MAX_LEVELS){ state=S.WIN; sfxWin(); saveHighScore(); return; }
          generateLevel(level);
          resetBalls();
          activeWide=0; activeSlow=0; activeLaser=0; shieldActive=false; paddle.w=paddle.baseW;
          state=S.PLAYING;
        }, 1300);
      }
    }
    
    function saveHighScore(){
      if(score>highScore){ highScore=score; localStorage.setItem('bwHS', highScore); }
      document.getElementById('hsVal').innerText = highScore;
    }
    function updateHUD(){
      document.getElementById('scoreVal').innerText = score;
      document.getElementById('levelVal').innerText = level;
      let livesDiv = document.getElementById('livesRow');
      livesDiv.innerHTML = '';
      for(let i=0;i<5;i++){ let heart = document.createElement('span'); heart.textContent='♥'; heart.style.cssText = i<lives ? 'color:#ff4081;text-shadow:0 0 6px #ff4081' : 'color:#555'; livesDiv.appendChild(heart); }
      let puDiv = document.getElementById('activePU');
      puDiv.innerHTML = '';
      if(activeWide>0) puDiv.innerHTML += `<span style="background:#00bcd422;border-color:#00bcd4;padding:0 6px;border-radius:8px;">⟺ ${activeWide.toFixed(0)}s</span>`;
      if(activeSlow>0) puDiv.innerHTML += `<span style="background:#ffeb3b22;border-color:#ffeb3b;">⏱ ${activeSlow.toFixed(0)}s</span>`;
      if(activeLaser>0) puDiv.innerHTML += `<span style="background:#f4433622;border-color:#f44336;">⚡ ${activeLaser.toFixed(0)}s</span>`;
      if(shieldActive) puDiv.innerHTML += `<span style="background:#9c27b022;border-color:#9c27b0;">🛡️ ACTIVE</span>`;
      document.getElementById('combo').style.opacity = combo>2 ? '1' : '0';
      document.getElementById('combo').innerText = combo>2 ? `×${combo} COMBO!` : '';
    }
    
    // drawing
    function draw(){
      ctx.clearRect(0,0,W,H);
      ctx.fillStyle = '#030a12';
      ctx.fillRect(0,0,W,H);
      // bricks
      bricks.forEach(b=>{
        if(b.dead) return;
        let grad = ctx.createLinearGradient(b.x,b.y,b.x,b.y+b.h);
        let col = `hsl(${200 - b.hp*15}, 80%, 58%)`;
        if(b.flash>0) grad.addColorStop(0,'#fff'); else grad.addColorStop(0,col);
        grad.addColorStop(1,`hsl(${200 - b.hp*15}, 85%, 35%)`);
        ctx.fillStyle = grad;
        ctx.shadowBlur = 6;
        ctx.shadowColor = '#00e5ff80';
        ctx.fillRect(b.x,b.y,b.w,b.h);
        ctx.shadowBlur=0;
        ctx.strokeStyle = '#ffffff30';
        ctx.strokeRect(b.x,b.y,b.w,b.h);
        if(b.special==='BOMB') { ctx.fillStyle='#fff'; ctx.font='bold 14px monospace'; ctx.fillText('💣',b.x+b.w/2-7,b.y+b.h/2+3); }
        if(b.special==='POWER') { ctx.fillStyle='gold'; ctx.font='bold 14px monospace'; ctx.fillText('⭐',b.x+b.w/2-6,b.y+b.h/2+4); }
        if(b.maxHp>1) for(let d=0;d<b.maxHp;d++){ ctx.beginPath(); ctx.arc(b.x+8+d*12, b.y+b.h-5, 3,0,Math.PI*2); ctx.fillStyle=d<b.hp?'#fff6':'#333'; ctx.fill(); }
      });
      // powerups
      powerups.forEach(p=>{ ctx.fillStyle=PU_COLOR[p.type]; ctx.shadowBlur=12; ctx.fillRect(p.x-p.w/2, p.y, p.w, p.h); ctx.fillStyle='white'; ctx.font='bold 14px monospace'; ctx.fillText(PU_ICON[p.type],p.x-8,p.y+14); });
      // lasers
      lasers.forEach(l=>{ ctx.fillStyle='#ff7b7b'; ctx.shadowBlur=12; ctx.fillRect(l.x,l.y,l.w,l.h); });
      // paddle
      ctx.shadowBlur=10; ctx.fillStyle = '#1fc3ff'; ctx.fillRect(paddle.x,paddle.y,paddle.w,paddle.h); ctx.fillStyle='#88ddff'; ctx.fillRect(paddle.x+4,paddle.y+3,paddle.w-8,4);
      // balls + trail
      balls.forEach(b=>{ b.trail.forEach(t=>{ ctx.globalAlpha=t.life*0.4; ctx.beginPath(); ctx.arc(t.x,t.y,b.r*0.8,0,Math.PI*2); ctx.fillStyle='#ffb347'; ctx.fill(); }); ctx.globalAlpha=1; ctx.shadowBlur=12; ctx.fillStyle='#ffc107'; ctx.beginPath(); ctx.arc(b.x,b.y,b.r,0,Math.PI*2); ctx.fill(); ctx.fillStyle='#ff8c00'; ctx.beginPath(); ctx.arc(b.x-2,b.y-2,2,0,Math.PI*2); ctx.fill(); });
      ctx.globalAlpha=1;
      particles.forEach(p=>{ ctx.fillStyle=p.col; ctx.globalAlpha=p.life; ctx.fillRect(p.x-3,p.y-3,6,6); });
      ctx.globalAlpha=1;
      if(shieldActive){ ctx.fillStyle='#aa66ff40'; ctx.fillRect(0,H-8,W,8); ctx.fillStyle='#ce93d8'; ctx.fillRect(0,H-8,W* (shieldTimer/12),8); }
      updateHUD();
      // overlays
      if(state === S.MENU){
        ctx.fillStyle='#000000aa'; ctx.fillRect(0,0,W,H); ctx.font='bold 64px Orbitron'; ctx.fillStyle='#00e5ff'; ctx.shadowBlur=16; ctx.fillText('BREAK', W/2-120, H/2-40); ctx.fillStyle='#ff4081'; ctx.fillText('WALLS', W/2+20, H/2+30); ctx.font='18px monospace'; ctx.fillStyle='#ccc'; ctx.fillText('CLICK / SPACE  |  ← →  |  PAUSE: P',W/2-200,H-70);
      }
      if(state === S.PAUSED){ ctx.fillStyle='#000000aa'; ctx.fillRect(0,0,W,H); ctx.font='bold 48px Orbitron'; ctx.fillStyle='cyan'; ctx.fillText('PAUSED',W/2-80,H/2); }
      if(state === S.GAME_OVER){ ctx.fillStyle='#000000cc'; ctx.fillRect(0,0,W,H); ctx.font='bold 52px Orbitron'; ctx.fillStyle='#ff5252'; ctx.fillText('GAME OVER',W/2-150,H/2); ctx.font='24px monospace'; ctx.fillStyle='white'; ctx.fillText(`SCORE ${score}  BEST ${highScore}`,W/2-130,H/2+70); }
      if(state === S.WIN){ ctx.fillStyle='#000000cc'; ctx.fillRect(0,0,W,H); ctx.font='bold 46px Orbitron'; ctx.fillStyle='gold'; ctx.fillText('★ PERFECT WIN ★',W/2-170,H/2); ctx.font='20px monospace'; ctx.fillStyle='white'; ctx.fillText(`FINAL SCORE ${score}`,W/2-100,H/2+70); }
      if(state === S.LEVEL_END){ ctx.fillStyle='#00000099'; ctx.fillRect(0,0,W,H); ctx.font='bold 36px Orbitron'; ctx.fillStyle='#69f0ae'; ctx.fillText(`LEVEL ${level} CLEAR!`,W/2-110,H/2); }
    }
    
    // input & init
    const keys = { ArrowLeft:false, ArrowRight:false };
    document.addEventListener('keydown',e=>{ if(e.key==='ArrowLeft') keys.ArrowLeft=true; if(e.key==='ArrowRight') keys.ArrowRight=true; if(e.key===' '||e.key==='Space'){ if(state===S.PLAYING) releaseStuck(); else if(state===S.MENU||state===S.GAME_OVER||state===S.WIN) startNewGame(); e.preventDefault(); } if(e.key==='p'||e.key==='P') togglePause(); if(e.key==='m') toggleMusic(); });
    document.addEventListener('keyup',e=>{ if(e.key==='ArrowLeft') keys.ArrowLeft=false; if(e.key==='ArrowRight') keys.ArrowRight=false; });
    canvas.addEventListener('mousemove',e=>{ if(state===S.PLAYING){ let rect=canvas.getBoundingClientRect(); let mx=(e.clientX-rect.left)*(W/rect.width); paddle.x=clamp(mx-paddle.w/2,0,W-paddle.w); } });
    canvas.addEventListener('click',()=>{ if(state===S.PLAYING) releaseStuck(); else if(state===S.MENU||state===S.GAME_OVER||state===S.WIN) startNewGame(); });
    function togglePause(){ if(state===S.PLAYING) state=S.PAUSED; else if(state===S.PAUSED) state=S.PLAYING; }
    function startNewGame(){ score=0; level=1; lives=3; combo=0; activeWide=0; activeSlow=0; activeLaser=0; shieldActive=false; paddle.w=paddle.baseW; generateLevel(1); resetBalls(); state=S.PLAYING; saveHighScore(); if(musicEnabled) startBackgroundMusic(); }
    
    document.getElementById('muteMusicBtn').onclick = ()=>{ toggleMusic(); };
    document.getElementById('muteSfxBtn').onclick = ()=>{ toggleSfx(); };
    document.getElementById('pauseGameBtn').onclick = ()=>{ togglePause(); };
    
    function gameLoop(now){
      if(!lastTimestamp) lastTimestamp=now;
      let dt = Math.min(0.033, (now-lastTimestamp)/1000);
      lastTimestamp=now;
      updateGame(dt);
      draw();
      requestAnimationFrame(gameLoop);
    }
    function init(){
      initAudio();
      generateLevel(1);
      resetBalls();
      state=S.MENU;
      highScore = localStorage.getItem('bwHS') ? parseInt(localStorage.getItem('bwHS')) : 0;
      document.getElementById('hsVal').innerText = highScore;
      if(musicEnabled) startBackgroundMusic();
      requestAnimationFrame(gameLoop);
    }
    init();
  })();
