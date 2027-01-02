// Выполняется в Chrome. Кости с глубиной, потом кожа слоями, потом сборка кадра
export default () => {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false })
  for (const e of ['EXT_color_buffer_float', 'EXT_float_blend', 'OES_texture_float_linear']) if (!gl.getExtension(e)) throw new Error('нет ' + e)
  const HEAD = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n'
  const VIEW = 'uniform vec3 uEye,uRight,uUp,uFwd; uniform vec2 uHalf;\n'
  const MESH = HEAD + VIEW + `layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in float kind;
    out vec3 vN; out vec3 vP; flat out float vK; out float vD;
    void main(){ vec3 q=p-uEye; vD=dot(q,uFwd); vN=vec3(dot(n,uRight),dot(n,uUp),-dot(n,uFwd)); vP=p; vK=kind;
      gl_Position=vec4(dot(q,uRight)/uHalf.x,dot(q,uUp)/uHalf.y,(vD-1.6)/1.5,1); }`
  const FULL = HEAD + 'void main(){vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*4.-1.;gl_Position=vec4(p,0,1);}'
  const make = (vs, fs) => {
    const program = gl.createProgram()
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
      gl.attachShader(program, s)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
    return program
  }
  // Кость: нормаль, вид (1 рабочая, 2 остальные, 3 хрящ), глубина
  const solid = make(MESH, HEAD + 'in vec3 vN; in vec3 vP; flat in float vK; in float vD; layout(location=0) out vec4 a; layout(location=1) out vec4 b; void main(){ a=vec4(normalize(vN),vK); b=vec4(vP,vD); }')
  // Кожа: каждый слой добавляет блик по краю, глубина со знаком даёт толщину
  const layer = make(MESH, HEAD + `in vec3 vN; in vec3 vP; in float vD; uniform sampler2D uDepth;
    layout(location=0) out vec4 near; layout(location=1) out vec4 far;
    void main(){ vec3 n=normalize(vN); bool front=gl_FrontFacing; float behind=texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).w;
      float f=1.-abs(n.z), rim=pow(f,2.5), edge=pow(f,7.); vec3 m=front?n:-n;
      float top=.5+.5*dot(m,normalize(vec3(-.55,.75,.35)));
      vec3 c=mix(vec3(.03,.36,.28),vec3(.42,1.,.80),top*top)*rim*1.25+vec3(.90,1.,.97)*edge*(.25+1.45*top);
      vec4 v=vec4(c*(front?1.:.30),front?-vD:vD);
      bool over=behind==0.||vD<behind; near=over?v:vec4(0); far=over?vec4(0):v; }`)
  const final = make(FULL, HEAD + VIEW + `uniform sampler2D uA,uB,uNear,uFar,uSkinN; uniform vec3 uJ,uFrom,uSide,uN; uniform float uSweep,uSectorR,uCut,uPx; out vec4 color;
    float sat(float x){return clamp(x,0.,1.);}
    void main(){
      ivec2 xy=ivec2(gl_FragCoord.xy); vec2 uv=(gl_FragCoord.xy/vec2(textureSize(uA,0))*2.-1.)*uHalf;
      vec4 a=texelFetch(uA,xy,0), b=texelFetch(uB,xy,0), near=texelFetch(uNear,xy,0), far=texelFetch(uFar,xy,0), sk=texelFetch(uSkinN,xy,0);
      bool bone=a.w>0.5, flesh=sk.w>0.; vec3 acc=vec3(0); float left=1.;
      vec3 ro=uEye+uRight*uv.x+uUp*uv.y;
      float in1=0.; vec3 sec=vec3(0); float secA=0.;
      float den=dot(uFwd,uN), ts=abs(den)>1e-3?dot(uJ-ro,uN)/den:-1.;
      vec3 q=ro+uFwd*ts-uJ; float r=length(q), x=r/uSectorR;
      if(ts>0.&&x<1.12&&uSweep>.02){
        float an=atan(dot(q,uSide),dot(q,uFrom)); in1=smoothstep(-.005,.005,an*r)*smoothstep(-.005,.005,(uSweep-an)*r);
        float v=sat(an/uSweep), fill=in1*smoothstep(1.,.985,x)*(.06+.30*pow(x,2.2))*(.4+.6*v), arc=in1*smoothstep(.020,.0,abs(x-1.));
        float k=degrees(an)/10., tick=in1*smoothstep(.07,.02,abs(fract(k+.5)-.5))*smoothstep(.885,.90,x)*smoothstep(.965,.95,x);
        sec=vec3(.20,.95,.64)*fill*.75+vec3(.82,1.,.93)*max(arc,tick*.6); secA=sat(fill*.75+max(arc,tick*.6)); }
      float bd=bone?b.w:9.;
      // сверху вниз: кожа спереди, мышечный слой, кость, кожа сзади
      float skin=flesh?sk.w:0., path=flesh?max(bone?bd-skin:near.w,0.):0.;
      vec3 sn=sk.xyz; float wrap=.5+.5*dot(sn,normalize(vec3(-.5,.7,.5)));
      vec3 h=normalize(normalize(vec3(-.45,.75,.62))+vec3(0,0,1));
      vec3 shell=near.rgb+(flesh?vec3(.80,1.,.93)*(pow(max(dot(sn,h),0.),40.)*.22+smoothstep(.72,1.,dot(sn,normalize(vec3(-.55,.45,.70))))*.07):vec3(0));
      acc+=shell; if(flesh) left*=1.-sat(.04+dot(near.rgb,vec3(.30)));
      if(secA>0.&&ts<max(skin,0.)+.0){ acc+=left*sec; left*=1.-secA; secA=0.; }
      vec3 med=mix(vec3(.004,.085,.068),vec3(.055,.40,.30),wrap*wrap);
      float m=1.-exp(-path*7.5); acc+=left*med*m; left*=1.-m*(bone?(a.w<1.5?.45:.80):1.);
      if(secA>0.&&ts<bd){ acc+=left*sec*(bone?.9:1.); left*=1.-secA; secA=0.; }
      if(bone){
        vec3 n=a.xyz; bool wk=a.w<1.5; float soft=a.w>2.5&&a.w<3.5?1.:0.; bool calm=a.w>3.5;
        // Затенение в щелях: между рёбрами, под краем таза, в глазницах
        float occ=0.; for(int i=0;i<28;i++){ float t=float(i)+.5, rad=.018*sqrt(t/28.)/uPx, g=t*2.39996+fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)*6.28;
          vec2 o=vec2(cos(g),sin(g))*rad; vec4 s=texelFetch(uB,clamp(xy+ivec2(o),ivec2(0),textureSize(uB,0)-1),0);
          if(s.w>0.){ vec3 d=s.xyz-b.xyz; vec3 dv=vec3(dot(d,uRight),dot(d,uUp),-dot(d,uFwd)); float l=length(dv)+1e-5; occ+=sat(dot(dv/l,n)-.12)*smoothstep(.05,.012,l); } }
        float ao=pow(sat(1.-occ/28.*2.4),1.25);
        float key=sat(dot(n,normalize(vec3(-.50,.62,.60)))), fillL=.5+.5*dot(n,normalize(vec3(.7,-.1,.4))), fr=pow(1.-sat(n.z),3.);
        float sp=pow(sat(dot(n,h)),28.);
        float e=(.16+.74*key+.20*fillL)*mix(.22,1.,ao);
        vec3 c=wk?mix(vec3(.05,.34,.26),vec3(1.30,1.42,1.30),smoothstep(0.,1.05,e))+vec3(1.)*sp*.25*ao+vec3(.30,1.,.72)*fr*.35
                 :mix(vec3(.02,.17,.14),vec3(.74,1.08,.96),smoothstep(.05,1.,e))+vec3(.7,1.,.9)*sp*.10*ao+vec3(.25,.80,.62)*fr*.16;
        if(soft>.5) c*=vec3(.55,.74,.72); if(calm) c*=vec3(.50,.66,.63);
        float hot=exp(-dot(b.xyz-uJ,b.xyz-uJ)*420.); if(wk) c+=vec3(.10,.75,.45)*hot*.45;
        float al=wk?.97:.86; acc+=left*c*al; left*=1.-al; }
      if(secA>0.){ acc+=left*sec; left*=1.-secA; }
      acc+=left*far.rgb; float back=flesh&&bone?max(far.w,0.):0.; 
      left*=1.-sat(dot(far.rgb,vec3(.2))+1.-exp(-back*7.5));
      float jd=length(ro-uJ-uFwd*dot(ro-uJ,uFwd)); acc+=vec3(.05,.85,.48)*exp(-jd*jd*150.)*.14;
      float fade=uCut>0.?smoothstep(uCut,uCut*.66,jd):1.;
      vec3 c=(1.-exp(-acc*1.55))*fade; float al=max((1.-left)*fade,max(c.r,max(c.g,c.b))); color=vec4(c,sat(al)); }`)

  const buffer = (url) => fetch(url).then((r) => r.arrayBuffer())
  window.render = async ({ url, s, w, h, ss, scale, outH, quality, cut }) => {
    const W = w * ss, H = h * ss, data = await buffer(url), [nb, ns] = new Uint32Array(data, 0, 2)
    canvas.width = W; canvas.height = H
    const tex = (fmt = gl.RGBA32F) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, W, H); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t }
    const target = (colors, depth) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); colors.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0)); gl.drawBuffers(colors.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); if (depth) { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, r) } return f }
    const A = tex(), B = tex(), N = tex(), F = tex(), SN = tex(), SP = tex()
    const mesh = (from, count) => { const o = gl.createVertexArray(); gl.bindVertexArray(o); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data, 8 + from * 28, count * 7), gl.STATIC_DRAW); [[0, 3, 0], [1, 3, 12], [2, 1, 24]].forEach(([i, n, at]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 28, at) }); return () => { gl.bindVertexArray(o); gl.drawArrays(gl.TRIANGLES, 0, count) } }
    const bones = mesh(0, nb), skin = mesh(nb, ns)
    const aim = (p, texs = {}) => {
      gl.useProgram(p); const u = (n) => gl.getUniformLocation(p, n)
      for (const [n, v] of [['uEye', s.eye], ['uRight', s.right], ['uUp', s.upv], ['uFwd', s.fwd], ['uJ', s.J], ['uFrom', s.from], ['uSide', s.side], ['uN', s.n]]) gl.uniform3fv(u(n), v)
      gl.uniform2f(u('uHalf'), (scale * w) / h, scale)
      for (const [n, v] of [['uSweep', s.sweep], ['uSectorR', s.radius], ['uCut', cut], ['uPx', (2 * scale) / H]]) gl.uniform1f(u(n), v)
      Object.entries(texs).forEach(([n, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u(n), i) })
    }
    const begin = (f, depth) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | (depth ? gl.DEPTH_BUFFER_BIT : 0)); (depth ? gl.enable : gl.disable).call(gl, gl.DEPTH_TEST) }
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE)
    begin(target([A, B], true), true); aim(solid); bones()
    begin(target([SN, SP], true), true); aim(solid); gl.enable(gl.CULL_FACE); skin(); gl.disable(gl.CULL_FACE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    // Кожа: в SN нормаль, глубина лежит в SP.w. Склеиваем, чтобы в сборке хватило одной текстуры
    begin(target([N, F]), false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); aim(layer, { uDepth: B }); skin(); gl.disable(gl.BLEND)
    const J = tex(); begin(target([J]), false); aim(join, { uN1: SN, uP1: SP }); gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    begin(null, false); aim(final, { uA: A, uB: B, uNear: N, uFar: F, uSkinN: J }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.finish()
    const e = gl.getError(); if (e) throw new Error('GL ' + e)
    for (const t of [A, B, N, F, SN, SP, J]) gl.deleteTexture(t)
    // Обрезаем пустое
    const small = new OffscreenCanvas(w, h), c = small.getContext('2d')
    c.imageSmoothingQuality = 'high'; c.drawImage(canvas, 0, 0, w, h)
    const px = c.getImageData(0, 0, w, h).data
    let [x0, y0, x1, y1] = [w, h, 0, 0]
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 10) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    const pad = 6; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w, x1 + pad); y1 = Math.min(h, y1 + pad)
    const k = Math.min(1, outH / (y1 - y0)), cw = Math.round((x1 - x0) * k), ch = Math.round((y1 - y0) * k)
    const out = new OffscreenCanvas(cw, ch), o = out.getContext('2d')
    o.imageSmoothingQuality = 'high'; o.drawImage(canvas, x0 * ss, y0 * ss, (x1 - x0) * ss, (y1 - y0) * ss, 0, 0, cw, ch)
    const blob = await out.convertToBlob({ type: 'image/webp', quality })
    const text = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob) })
    return { data: text.split(',')[1], crop: [x0, y0, x1, y1], w: cw, h: ch }
  }
  const join = make(FULL, HEAD + 'uniform sampler2D uN1,uP1; out vec4 o; void main(){ ivec2 p=ivec2(gl_FragCoord.xy); o=vec4(texelFetch(uN1,p,0).xyz,texelFetch(uP1,p,0).w); }')
}
