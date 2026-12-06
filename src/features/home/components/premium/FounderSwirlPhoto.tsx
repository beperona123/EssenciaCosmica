"use client";

import { useEffect, useRef, useState } from "react";
import Image, { getImageProps } from "next/image";
import { cn } from "@/lib/utils";
import { clientToImageUv } from "./swirlGeometry";

/**
 * Founder photo with a living swirl: a WebGL fragment shader twists, smears and tints everything
 * around the face while an elliptical mask keeps the face itself untouched. It never stops moving;
 * scrolling, hovering (mouse) and dragging a finger across it (touch) add energy and a local vortex.
 *
 * The plain <Image> stays underneath as the poster (and the accessible image): without WebGL, before
 * the texture is ready, or if anything fails, the visitor sees the photo as it is. Reduced motion
 * gets one still frame of the effect and no loop.
 */

type Props = {
  src: string;
  alt: string;
  /** Intrinsic size of `src`, used for the cover mapping. */
  width: number;
  height: number;
  /** Face centre in image UV (0..1, top-left origin). */
  face: [number, number];
  /** Face half-size as a share of the image height (x, y). */
  faceRadius: [number, number];
  /** object-position of the crop, as fractions (0.5, 0.32 ≈ `object-[center_32%]`). */
  position?: [number, number];
  sizes: string;
  className?: string;
};

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uTex;
uniform vec2 uRes;
uniform vec2 uImg;
uniform vec2 uPos;
uniform vec2 uFace;
uniform vec2 uFaceR;
uniform float uTime;
uniform float uEnergy;
uniform float uSpin;
uniform vec2 uPointer;
uniform float uPointerAmt;
varying vec2 vUv;

const float TAU = 6.2831853;
float ia;

// Canvas UV (top-left origin) -> image UV, like CSS object-fit: cover + object-position.
vec2 cover(vec2 uv) {
  float ca = uRes.x / uRes.y;
  vec2 st = uv;
  if (ca > ia) {
    float range = ia / ca;
    st.y = uv.y * range + (1.0 - range) * uPos.y;
  } else {
    float range = ca / ia;
    st.x = uv.x * range + (1.0 - range) * uPos.x;
  }
  return st;
}

vec2 toA(vec2 st) { return (st - uFace) * vec2(ia, 1.0); }
vec2 fromA(vec2 q) { return q / vec2(ia, 1.0) + uFace; }
vec2 rot(vec2 q, float a) { float c = cos(a), s = sin(a); return vec2(c * q.x - s * q.y, s * q.x + c * q.y); }
// Mirror outside the image instead of stretching its edge pixels.
vec2 mirror(vec2 st) { return 1.0 - abs(1.0 - mod(st, 2.0)); }
vec3 tex(vec2 q) { return texture2D(uTex, mirror(fromA(q))).rgb; }

float faceMask(vec2 q) {
  float d = length(q / uFaceR);
  return smoothstep(1.0, 1.85, d);
}

void main() {
  ia = uImg.x / uImg.y;
  vec2 st = cover(vec2(vUv.x, 1.0 - vUv.y));
  vec2 q = toA(st);
  float m = faceMask(q);
  float t = uTime;
  float r = length(q);
  float ang = atan(q.y, q.x);

  // Circular deformation: a twist that grows outward and breathes, plus a radial ripple.
  float e = 1.0 + uEnergy;
  float twist = m * (0.26 * sin(t * 0.33 + r * 3.2) + 0.34 * e * r * sin(t * 0.19 + uSpin * 0.8) + uSpin * 0.3 * r);
  float ripple = 1.0 + m * 0.028 * e * sin(r * 15.0 - t * 1.1 + ang * 2.0);
  vec2 w = rot(q * ripple, twist);

  // Local vortex under the pointer / finger (never over the face: it is masked too).
  vec2 pq = toA(uPointer);
  vec2 dq = w - pq;
  float pa = uPointerAmt * m * 2.4 * exp(-dot(dq, dq) / 0.018);
  w = pq + rot(dq, pa);

  // Long-exposure smear along the circle, with split RGB for the prismatic fringe.
  float blur = m * (0.12 + 0.2 * uEnergy + 0.5 * pa);
  float ca = m * (0.018 + 0.02 * uEnergy);
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 9; i++) {
    float k = float(i) / 8.0 - 0.5;
    float wt = 1.0 - abs(k) * 1.2;
    float a = k * blur;
    acc.r += tex(rot(w, a + ca)).r * wt;
    acc.g += tex(rot(w, a)).g * wt;
    acc.b += tex(rot(w, a - ca)).b * wt;
    wsum += wt;
  }
  vec3 smear = acc / wsum;
  vec3 base = tex(q);
  // Keep the photo legible under the swirl, as in a long exposure with a steady subject.
  vec3 col = mix(base, smear, m * 0.8);

  // Rings: thin iridescent filaments and soft violet ribbons that orbit the face.
  float wr = length(w);
  float wa = atan(w.y, w.x);
  float ring = wr * 13.0 + 1.1 * sin(wa * 2.0 + t * 0.45) + 0.6 * sin(wa * 3.0 - t * 0.3) - t * 0.7;
  float fil = pow(0.5 + 0.5 * sin(ring), 22.0);
  float fil2 = pow(0.5 + 0.5 * sin(ring * 1.7 + 1.3), 40.0);
  vec3 rainbow = 0.5 + 0.5 * cos(TAU * (ring * 0.045 + 0.12 * sin(wa) + vec3(0.0, 0.33, 0.67)));
  float ribbon = smoothstep(0.25, 0.95, 0.5 + 0.5 * sin(wr * 5.0 - t * 0.4 + sin(wa * 2.0 + t * 0.2) * 1.4));

  vec3 violet = vec3(0.56, 0.30, 0.86);
  col = mix(col, col * vec3(0.86, 0.66, 1.08) + vec3(0.07, 0.0, 0.11), 0.45 * m);
  col = mix(col, col * violet * 1.25, ribbon * 0.35 * m);
  col += (fil * 0.38 + fil2 * 0.26) * mix(vec3(1.0), rainbow, 0.75) * m * (0.8 + 0.6 * uEnergy);

  gl_FragColor = vec4(col, 1.0);
}`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error("[FounderSwirlPhoto] shader:", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function FounderSwirlPhoto({
  src,
  alt,
  width,
  height,
  face,
  faceRadius,
  position = [0.5, 0.32],
  sizes,
  className,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const gl = canvas.getContext("webgl", { antialias: false, alpha: false, premultipliedAlpha: false });
    // A context lost earlier (GPU reset, tab memory pressure) cannot compile: keep the plain photo.
    if (!gl || gl.isContextLost()) return;

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error("FounderSwirlPhoto: shader link failed", gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return;
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, "aPos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const u = (name: string) => gl.getUniformLocation(program, name);
    const uRes = u("uRes"), uImg = u("uImg"), uPos = u("uPos"), uFace = u("uFace"), uFaceR = u("uFaceR");
    const uTime = u("uTime"), uEnergy = u("uEnergy"), uSpin = u("uSpin"), uPointer = u("uPointer"), uPointerAmt = u("uPointerAmt");
    gl.uniform2f(uPos, position[0], position[1]);
    gl.uniform2f(uFace, face[0], face[1]);
    gl.uniform2f(uFaceR, faceRadius[0], faceRadius[1]);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Interaction state, eased every frame.
    const s = {
      energy: 0, energyTarget: 0, spin: 0, spinVel: 0,
      pointer: [face[0], face[1] + 0.3] as [number, number], pointerTarget: [face[0], face[1] + 0.3] as [number, number],
      pointerAmt: 0, pointerAmtTarget: 0,
      lastScroll: window.scrollY, time: 0, last: performance.now(),
      visible: false, raf: 0, hasTexture: false, imgW: width, imgH: height,
    };

    const resize = () => {
      // Layout size, not the transformed box: the reveal's scale(1.1) settles without a resize event.
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (reduced) draw();
    };

    function draw() {
      if (!s.hasTexture) return;
      gl!.uniform2f(uRes, canvas!.width, canvas!.height);
      gl!.uniform2f(uImg, s.imgW, s.imgH);
      gl!.uniform1f(uTime, reduced ? 4.0 : s.time);
      gl!.uniform1f(uEnergy, s.energy);
      gl!.uniform1f(uSpin, s.spin);
      gl!.uniform2f(uPointer, s.pointer[0], s.pointer[1]);
      gl!.uniform1f(uPointerAmt, s.pointerAmt);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - s.last) / 1000);
      s.last = now;
      s.time += dt * (1 + s.energy * 0.8);
      // Scroll velocity feeds energy and spin; both settle back on their own.
      const scroll = window.scrollY;
      const dy = scroll - s.lastScroll;
      s.lastScroll = scroll;
      s.energyTarget = Math.min(2, s.energyTarget + Math.abs(dy) * 0.004);
      s.spinVel += dy * 0.0009;
      s.energyTarget *= Math.exp(-dt * 1.6);
      s.energy += (s.energyTarget - s.energy) * (1 - Math.exp(-dt * 6));
      s.spinVel *= Math.exp(-dt * 2.2);
      s.spin += s.spinVel * dt * 60; // per 60 Hz frame, so 120 Hz screens spin the same
      const k = 1 - Math.exp(-dt * 7);
      s.pointer[0] += (s.pointerTarget[0] - s.pointer[0]) * k;
      s.pointer[1] += (s.pointerTarget[1] - s.pointer[1]) * k;
      s.pointerAmt += (s.pointerAmtTarget - s.pointerAmt) * (1 - Math.exp(-dt * 3));
      draw();
      s.raf = s.visible && !document.hidden ? requestAnimationFrame(frame) : 0;
    };

    const start = () => {
      if (reduced || s.raf || !s.visible || !s.hasTexture || document.hidden) return;
      s.last = performance.now();
      s.lastScroll = window.scrollY;
      s.raf = requestAnimationFrame(frame);
    };

    const toImageUv = (clientX: number, clientY: number) =>
      clientToImageUv(clientX, clientY, canvas.getBoundingClientRect(), s.imgW / s.imgH, position);

    let lastPt: [number, number] | null = null;
    const move = (clientX: number, clientY: number) => {
      const p = toImageUv(clientX, clientY);
      if (lastPt) {
        const v = Math.hypot(p[0] - lastPt[0], p[1] - lastPt[1]);
        s.energyTarget = Math.min(2, s.energyTarget + v * 6);
        s.spinVel += (p[0] - lastPt[0]) * 0.6;
      }
      lastPt = p;
      s.pointerTarget = p;
      s.pointerAmtTarget = 1;
    };
    const leave = () => {
      lastPt = null;
      s.pointerAmtTarget = 0;
    };

    // Mouse/pen via pointer events. Touch via passive touch events, which keep firing while the page
    // scrolls: a finger dragging across the photo stirs it without ever blocking the scroll.
    const onPointerMove = (e: PointerEvent) => { if (e.pointerType !== "touch") move(e.clientX, e.clientY); };
    const onPointerLeave = (e: PointerEvent) => { if (e.pointerType !== "touch") leave(); };
    const onTouch = (e: TouchEvent) => { const t = e.touches[0]; if (t) move(t.clientX, t.clientY); };
    wrap.addEventListener("pointermove", onPointerMove);
    wrap.addEventListener("pointerleave", onPointerLeave);
    wrap.addEventListener("touchstart", onTouch, { passive: true });
    wrap.addEventListener("touchmove", onTouch, { passive: true });
    wrap.addEventListener("touchend", leave, { passive: true });
    wrap.addEventListener("touchcancel", leave, { passive: true });

    const io = new IntersectionObserver(([entry]) => {
      s.visible = entry.isIntersecting;
      start();
    }, { rootMargin: "100px" });
    io.observe(wrap);
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const onVisibility = () => start();
    document.addEventListener("visibilitychange", onVisibility);
    // GPU reset or memory pressure (iOS backgrounding): hide the dead canvas so the poster shows again.
    const onContextLost = () => {
      cancelAnimationFrame(s.raf);
      s.raf = 0;
      s.hasTexture = false;
      setReady(false);
    };
    canvas.addEventListener("webglcontextlost", onContextLost);

    // The optimized variant (AVIF/WebP, ~1080 px wide; q=75, the only quality next.config allows) through Next's image loader.
    const { props } = getImageProps({ src, alt: "", width: 540, height: Math.round((540 * height) / width), quality: 75 });
    let texture: WebGLTexture | null = null;
    const img = new window.Image();
    img.decoding = "async";
    img.onload = () => {
      texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      s.imgW = img.naturalWidth;
      s.imgH = img.naturalHeight;
      s.hasTexture = true;
      resize();
      draw();
      setReady(true);
      start();
    };
    img.src = props.src;

    return () => {
      cancelAnimationFrame(s.raf);
      img.onload = null;
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      wrap.removeEventListener("pointermove", onPointerMove);
      wrap.removeEventListener("pointerleave", onPointerLeave);
      wrap.removeEventListener("touchstart", onTouch);
      wrap.removeEventListener("touchmove", onTouch);
      wrap.removeEventListener("touchend", leave);
      wrap.removeEventListener("touchcancel", leave);
      // Free what this run created, but never lose the context: the canvas outlives the effect
      // (StrictMode re-runs it on the same element in dev) and a lost context cannot compile again.
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
    // Props are static per mount; the effect owns the GL context for the component's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={wrapRef} className={cn("absolute inset-0", className)}>
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        className="object-cover"
        style={{ objectPosition: `${position[0] * 100}% ${position[1] * 100}%` }}
      />
      <canvas
        ref={canvasRef}
        aria-hidden
        className={cn(
          "absolute inset-0 h-full w-full transition-opacity duration-1000 ease-[var(--ease-out-strong)]",
          ready ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}
