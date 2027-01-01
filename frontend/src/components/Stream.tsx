import { useEffect, useRef } from 'react'

/**
 * A living picture of an audit. Rows of data arrive as a cloud, pass a scanning gate, and leave as an
 * ordered table. Leaks look like everything else until the gate exposes them and they fall out.
 */
const VERT = `
attribute vec4 a;
uniform float time, aspect, dpr, part, still;
uniform vec2 mouse, shift;
varying vec3 color; varying float alpha;
void main() {
  vec3 p; float size = 1.0; alpha = 1.0;
  float swing = 0.08 * sin(time * 0.21);
  if (part < 0.5) {
    float t = fract(a.x + time * 0.035 * (0.75 + a.z * 0.5));
    float x = mix(-4.4, 4.4, t);
    float leak = step(a.w, 0.085);
    float ang = a.y * 6.2832 + time * 0.16 + x * 0.75;
    float squeeze = smoothstep(-3.6, -0.1, x);
    float r = (0.18 + 1.25 * sqrt(a.z)) * mix(1.15, 0.62, squeeze);
    vec3 cloud = vec3(x, r * sin(ang) + 0.16 * sin(x * 2.3 + a.w * 40.0 + time * 0.5), r * cos(ang) + 0.16 * cos(x * 1.9 + a.x * 30.0));
    float row = floor(a.y * 13.0) - 6.0, lane = floor(a.z * 9.0) - 4.0;
    vec3 grid = vec3(x, row * 0.135 + 0.05 * sin(x * 1.6 - time * 0.7 + lane * 0.5), lane * 0.19);
    float o = smoothstep(-0.04, 0.75, x);
    p = mix(cloud, grid, o * o * (3.0 - 2.0 * o));
    float fall = max(x, 0.0);
    if (leak > 0.5) {
      p = mix(cloud, vec3(0.42 * fall + 0.25 * (a.y - 0.5) * fall, cloud.y - 0.95 * fall * fall, cloud.z * (1.0 + 0.5 * fall)), step(0.0, x));
      alpha = 1.0 - smoothstep(0.5, 1.75, fall);
    }
    float flash = exp(-14.0 * abs(x));
    vec3 before = mix(vec3(0.46, 0.34, 1.0), vec3(0.24, 0.44, 1.0), a.w);
    vec3 after = mix(vec3(0.16, 0.80, 0.93), vec3(0.45, 0.93, 1.0), a.x);
    color = mix(before, after, smoothstep(-0.05, 0.18, x)) + flash * 0.5;
    if (leak > 0.5) color = mix(color, vec3(1.0, 0.30, 0.42), smoothstep(-0.12, 0.02, x));
    size = 1.0 + 0.9 * a.w * a.w + leak * smoothstep(-0.05, 0.1, x) * 1.6 + flash;
    alpha *= smoothstep(0.0, 0.10, t) * smoothstep(1.0, 0.86, t) * (0.52 + 0.55 * a.z);
  } else {
    float ang = a.x * 6.2832;
    float wave = pow(0.5 + 0.5 * sin(ang * 2.0 - time * 1.3), 6.0) + 0.7 * pow(0.5 + 0.5 * sin(ang * 3.0 + time * 0.8), 10.0);
    float band = floor(a.y * 3.0);
    float rad = 1.36 + band * 0.075 + (a.z - 0.5) * 0.022;
    p = vec3((a.w - 0.5) * 0.05, rad * sin(ang), rad * cos(ang));
    color = mix(vec3(0.42, 0.40, 1.0), vec3(0.55, 0.95, 1.0), clamp(wave, 0.0, 1.0));
    size = 0.8 + 1.3 * wave; alpha = 0.20 + 0.75 * wave;
    if (band > 1.5) alpha *= step(0.5, fract(a.x * 36.0)) * 0.8;
  }
  float yaw = -0.62 + mouse.x * 0.22 + swing, tilt = 0.20 + mouse.y * 0.14;
  p = vec3(p.x * cos(yaw) + p.z * sin(yaw), p.y, -p.x * sin(yaw) + p.z * cos(yaw));
  p = vec3(p.x, p.y * cos(tilt) - p.z * sin(tilt), p.y * sin(tilt) + p.z * cos(tilt));
  float w = 4.6 - p.z;
  float f = 2.05 * min(1.0, aspect * 1.05);
  gl_Position = vec4(p.x * f / aspect + shift.x * w, p.y * f + shift.y * w, 0.0, w);
  float near = 4.6 / w;
  gl_PointSize = dpr * size * 2.75 * near;
  alpha *= clamp(near * 1.05 - 0.15, 0.0, 1.0);
}`
const FRAG = `
precision mediump float;
varying vec3 color; varying float alpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-3.2 * d * d) * smoothstep(1.0, 0.7, d);
  gl_FragColor = vec4(color * a * alpha, a * alpha);
}`

export default function Stream({ count = 15000, shift = [0, 0], className = '' }: { count?: number; shift?: [number, number]; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [sx, sy] = shift
  useEffect(() => {
    const canvas = ref.current
    const gl = canvas?.getContext?.('webgl', { alpha: true, antialias: false, premultipliedAlpha: true })
    if (!canvas || !gl) return
    const shader = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s }
    const prog = gl.createProgram()!
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return
    gl.useProgram(prog)
    const small = window.innerWidth < 800
    const n = small ? Math.round(count * 0.45) : count
    const ring = small ? 2600 : 5200
    const data = new Float32Array((n + ring) * 4)
    let seed = 7
    for (let i = 0; i < data.length; i++) { seed = (seed * 16807) % 2147483647; data[i] = seed / 2147483647 }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    const a = gl.getAttribLocation(prog, 'a')
    gl.enableVertexAttribArray(a)
    gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 0, 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    const u = (k: string) => gl.getUniformLocation(prog, k)
    const U = { time: u('time'), aspect: u('aspect'), dpr: u('dpr'), part: u('part'), mouse: u('mouse'), shift: u('shift') }
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let mx = 0, my = 0, tx = 0, ty = 0, frame = 0, visible = true
    const t0 = performance.now()
    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr)
      if (!w || !h) { if (!calm) frame = requestAnimationFrame(draw); return }
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      gl.viewport(0, 0, w, h)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      mx += (tx - mx) * 0.04; my += (ty - my) * 0.04
      gl.uniform1f(U.time, 30 + (calm ? 0 : (now - t0) / 1000))
      gl.uniform1f(U.aspect, w / h)
      gl.uniform1f(U.dpr, dpr)
      gl.uniform2f(U.mouse, mx, my)
      gl.uniform2f(U.shift, window.innerWidth < 1000 ? 0 : sx, sy)
      gl.uniform1f(U.part, 0); gl.drawArrays(gl.POINTS, 0, n)
      gl.uniform1f(U.part, 1); gl.drawArrays(gl.POINTS, n, ring)
      if (!calm && visible) frame = requestAnimationFrame(draw)
    }
    const move = (e: PointerEvent) => { tx = (e.clientX / window.innerWidth) * 2 - 1; ty = (e.clientY / window.innerHeight) * 2 - 1 }
    const resize = () => { if (calm) draw(0) }
    const seen = new IntersectionObserver(([e]) => {
      const was = visible
      visible = e.isIntersecting
      if (visible && !was && !calm) { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw) }
    })
    seen.observe(canvas)
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('resize', resize)
    frame = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(frame); seen.disconnect(); window.removeEventListener('pointermove', move); window.removeEventListener('resize', resize) }
  }, [count, sx, sy])
  return <canvas ref={ref} className={`stream ${className}`} aria-hidden />
}
