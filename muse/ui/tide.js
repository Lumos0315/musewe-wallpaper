// Paint a dusk seascape at the current viewport. The static sky is cached, while
// glints on the water follow a pair of moving wave fronts at different speeds.
function paintTide(canvas, live = false) {
  let w, h, sea, sunX, sunR, sky, glints, running = false, timer = 0, t = 0;
  const c = canvas.getContext("2d", { alpha: false });
  function setup() {
    w = canvas.width = Math.min(2200, Math.max(1, canvas.clientWidth || canvas.width));
    h = canvas.height = Math.max(1, canvas.clientHeight || canvas.height);
    sea = h * 0.59; sunX = w * 0.766; sunR = Math.min(w, h) * 0.113;
    let seed = 704;
    const rand = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
    sky = document.createElement("canvas");
    sky.width = w; sky.height = h;
    const b = sky.getContext("2d");
    const g = b.createLinearGradient(0, 0, 0, h);
    for (const [at, color] of [[0,"#0e183a"],[.29,"#15628c"],[.50,"#3fc2c8"],[.59,"#ffdbad"],
      [.594,"#659bab"],[.76,"#185779"],[1,"#071533"]]) g.addColorStop(at, color);
    b.fillStyle = g; b.fillRect(0, 0, w, h);
    const glow = b.createRadialGradient(sunX, sea, 0, sunX, sea, sunR * 4.3);
    for (const [at, color] of [[0,"#ffb579"],[.35,"#ff926d99"],[1,"#ff9b8600"]]) glow.addColorStop(at, color);
    b.fillStyle = glow; b.fillRect(0, 0, w, h);
    for (let i = 0; i < w * h / 3200; i++) {
      const y = rand() * sea * .88;
      b.fillStyle = "rgba(245,250,255," + (.9 * rand() * (1 - y / sea)) + ")";
      const size = .5 + 1.7 * rand() ** 4;
      b.fillRect(rand() * w, y, size, size);
    }
    b.save();
    b.beginPath(); b.rect(0, 0, w, sea); b.clip();
    b.fillStyle = "#fff0cb";
    b.beginPath(); b.arc(sunX, sea - sunR * .82, sunR, 0, 2 * Math.PI); b.fill();
    // Fine cloud streaks catch the last light.
    for (let i = 0; i < 56; i++) {
      const x = rand() * w, y = sea * (.58 + .4 * rand());
      b.fillStyle = "rgba(255,229,194," + (.05 + .18 * rand()) + ")";
      b.beginPath(); b.ellipse(x, y, w * (.02 + .12 * rand()), Math.max(.35, h * .002 * rand()), -.017, 0, 7); b.fill();
    }
    b.restore();
    const ridge = (points, color) => {
      b.beginPath(); b.moveTo(points[0][0]*w, points[0][1]*h);
      function segment(ax, ay, bx, by, depth) {
        if (!depth) { b.lineTo(bx, by); return; }
        const mx = (ax + bx) / 2, my = (ay + by) / 2 + (rand() - .5) * Math.abs(bx - ax) * .21;
        segment(ax, ay, mx, my, depth-1); segment(mx, my, bx, by, depth-1);
      }
      for (let i = 1; i < points.length; i++) segment(points[i-1][0]*w, points[i-1][1]*h, points[i][0]*w, points[i][1]*h, 6);
      b.closePath(); b.fillStyle = color; b.fill();
    };
    ridge([[0,.41],[.11,.32],[.24,.475],[.33,.44],[.48,.55],[.61,.59],[0,.59]], "#407b90");
    ridge([[1,.39],[.93,.51],[.886,.515],[.825,.59],[1,.59]], "#395779");
    ridge([[0,.32],[.065,.434],[.17,.46],[.23,.53],[.3,.54],[.415,.60],[0,.64]], "#184265");
    ridge([[0,.495],[.09,.52],[.17,.63],[.245,.655],[.155,.672],[0,.685]], "#0b2846");
    ridge([[1,.483],[.97,.52],[.96,.56],[.90,.62],[1,.64]], "#192f50");
    glints = Array.from({length:Math.min(4400, Math.ceil(w * h / 320))}, () => {
      const depth = rand() ** 1.7, y = sea + depth * (h - sea);
      const highlight = rand() < .21;
      const x = highlight ? sunX + (rand()+rand()-1) * sunR * (1 + depth * 2.8) : rand() * w;
      return { x, y, depth, length: w * (.002 + rand() * .025) * (.35 + depth),
        phase: rand() * 6.28, alpha: (.05 + rand() * (highlight ? .9 : .3)) * (1 - .6 * depth),
        color: highlight ? "#ffdcac" : rand() < .6 ? "#8ce9e0" : "#0b2440" };
    });
  }
  function paint() {
    c.globalAlpha = 1; c.drawImage(sky, 0, 0);
    for (const g of glints) {
      const wave = Math.sin(t * 1.7 - g.depth * 23 + g.x / 55 + g.phase);
      const swell = Math.sin(t * .9 + g.depth * 15);
      c.globalAlpha = g.alpha * (.62 + .38 * wave);
      c.fillStyle = g.color;
      c.fillRect(g.x + g.length * .12 * swell, g.y + g.depth * (wave + swell) * 1.2,
        g.length * (1 + .26 * wave), Math.max(.55, .45 + g.depth * h * .003));
    }
    c.globalAlpha = 1;
  }
  function tick() {
    clearTimeout(timer);
    if (running && !document.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      t += .066; paint(); timer = setTimeout(tick, 66);
    }
  }
  setup(); paint();
  if (live) {
    window.addEventListener("message", e => {
      if (e.source !== parent || e.data?.type !== "muse:play") return;
      running = e.data.play; tick();
    });
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("resize", () => { setup(); paint(); });
  }
}
