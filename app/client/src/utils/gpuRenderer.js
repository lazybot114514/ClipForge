/**
 * ClipForge WebGL2 GPU Real-Time Frame Processor
 * Runs Color Grading (Exposure, Contrast, Saturation, Temp, Tint), Unsharp Mask Sharpness,
 * 9-Tap Edge-Preserving Skin Beauty (磨皮柔肤 + 肤色提亮), GPU Chroma Key w/ Spill Suppression,
 * and Radial Vignette in a single hardware-accelerated fragment shader pass.
 */

const VERT_SRC = `#version 300 es
precision highp float;
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_tex;
uniform vec2 u_texelSize;

// Lumetri Color
uniform float u_exposure;    // -1..1
uniform float u_contrast;    // -50..50
uniform float u_saturation;  // -100..100
uniform float u_temperature; // -50..50
uniform float u_tint;        // -50..50
uniform float u_sharpness;   // 0..100
uniform float u_vignette;    // 0..100

// Natural Portrait Beauty
uniform float u_skinSmooth;  // 0..100
uniform float u_skinBright;  // 0..100

// GPU Chroma Key
uniform int u_chromaEnabled;
uniform vec3 u_chromaColor;
uniform float u_chromaSim;
uniform float u_chromaSmooth;

float skinMask(vec3 rgb) {
  // Smooth YCbCr-based skin detector (works reliably across East Asian & warm skin tones)
  float cb = -0.168736 * rgb.r - 0.331264 * rgb.g + 0.5 * rgb.b + 0.5;
  float cr =  0.5 * rgb.r - 0.418688 * rgb.g - 0.081312 * rgb.b + 0.5;
  float dCb = smoothstep(0.30, 0.36, cb) * (1.0 - smoothstep(0.49, 0.55, cb));
  float dCr = smoothstep(0.51, 0.55, cr) * (1.0 - smoothstep(0.67, 0.73, cr));
  return clamp(dCb * dCr, 0.0, 1.0);
}

void main() {
  vec4 src = texture(u_tex, v_uv);
  vec3 col = src.rgb;
  float alpha = src.a;

  // 1. GPU Edge-Preserving Bilateral Skin Smoothing (9-tap)
  if (u_skinSmooth > 0.5 || u_skinBright > 0.5) {
    float mask = skinMask(col);
    if (u_skinSmooth > 0.5 && mask > 0.02) {
      vec3 sum = col;
      float wSum = 1.0;
      float radius = 1.5 + (u_skinSmooth / 100.0) * 2.5;
      vec2 stepUV = u_texelSize * radius;
      vec2 offsets[8] = vec2[](
        vec2(-1.0, 0.0), vec2(1.0, 0.0), vec2(0.0, -1.0), vec2(0.0, 1.0),
        vec2(-0.7, -0.7), vec2(0.7, -0.7), vec2(-0.7, 0.7), vec2(0.7, 0.7)
      );
      for (int i = 0; i < 8; i++) {
        vec3 s = texture(u_tex, v_uv + offsets[i] * stepUV).rgb;
        float diff = length(s - col);
        float w = exp(-diff * diff * 26.0);
        sum += s * w;
        wSum += w;
      }
      vec3 blurred = sum / wSum;
      col = mix(col, blurred, (u_skinSmooth / 100.0) * 0.82 * mask);
    }
    if (u_skinBright > 0.5 && mask > 0.02) {
      float b = (u_skinBright / 100.0) * 0.16 * mask;
      col = clamp(col + vec3(b * 1.05, b * 0.98, b * 0.92), 0.0, 1.0);
    }
  }

  // 2. GPU Unsharp Mask Sharpness
  if (u_sharpness > 1.0) {
    vec3 blur = (
      texture(u_tex, v_uv + vec2(-u_texelSize.x, 0.0)).rgb +
      texture(u_tex, v_uv + vec2( u_texelSize.x, 0.0)).rgb +
      texture(u_tex, v_uv + vec2(0.0, -u_texelSize.y)).rgb +
      texture(u_tex, v_uv + vec2(0.0,  u_texelSize.y)).rgb
    ) * 0.25;
    col = clamp(col + (col - blur) * (u_sharpness / 55.0), 0.0, 1.0);
  }

  // 3. GPU Chroma Key with Green/Blue Spill Suppression
  if (u_chromaEnabled == 1) {
    vec2 keyCbCr = vec2(
      -0.168736 * u_chromaColor.r - 0.331264 * u_chromaColor.g + 0.5 * u_chromaColor.b,
       0.5 * u_chromaColor.r - 0.418688 * u_chromaColor.g - 0.081312 * u_chromaColor.b
    );
    vec2 pxCbCr = vec2(
      -0.168736 * col.r - 0.331264 * col.g + 0.5 * col.b,
       0.5 * col.r - 0.418688 * col.g - 0.081312 * col.b
    );
    float dist = distance(pxCbCr, keyCbCr);
    float sim = max(0.02, u_chromaSim / 150.0);
    float sm = max(0.01, u_chromaSmooth / 160.0);
    float keyMask = smoothstep(sim, sim + sm, dist);
    alpha *= keyMask;
    // Mild despill on semi-transparent edges
    if (keyMask < 0.98 && u_chromaColor.g > u_chromaColor.r) {
      float avgRB = (col.r + col.b) * 0.5;
      col.g = mix(min(col.g, avgRB * 1.08), col.g, keyMask);
    }
  }

  // 4. Lumetri Color Grading (Exposure, Contrast, Temperature, Tint, Saturation)
  col *= pow(2.0, u_exposure * 1.1);
  float c = 1.0 + (u_contrast / 100.0);
  col = (col - 0.5) * c + 0.5;

  float temp = u_temperature / 140.0;
  float tint = u_tint / 170.0;
  col.r += temp;
  col.b -= temp;
  col.g -= tint;

  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float sat = max(0.0, 1.0 + (u_saturation / 100.0));
  col = mix(vec3(luma), col, sat);

  // 5. Radial Vignette
  if (u_vignette > 1.0) {
    float d = distance(v_uv, vec2(0.5));
    float vig = smoothstep(0.32, 0.85, d) * (u_vignette / 115.0);
    col *= (1.0 - vig);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), clamp(alpha, 0.0, 1.0));
}`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const err = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`WebGL2 Shader error: ${err}`);
  }
  return s;
}

function hexToNormRgb(hex = '#00ff00') {
  const clean = (hex || '#00ff00').replace('#', '');
  return [
    parseInt(clean.slice(0, 2) || '00', 16) / 255,
    parseInt(clean.slice(2, 4) || 'ff', 16) / 255,
    parseInt(clean.slice(4, 6) || '00', 16) / 255,
  ];
}

export class ClipForgeGPUProcessor {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.gl = this.canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.ready = false;
    this.rendererName = 'Canvas 2D';
    if (!this.gl) return;

    try {
      const gl = this.gl;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        this.rendererName = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || 'WebGL2 GPU';
      } else {
        this.rendererName = 'WebGL2 GPU';
      }

      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(prog));
      }
      this.program = prog;

      // Fullscreen quad
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      // Reusable GPU texture
      this.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      this.uniforms = {};
      const names = [
        'u_tex', 'u_texelSize', 'u_exposure', 'u_contrast', 'u_saturation',
        'u_temperature', 'u_tint', 'u_sharpness', 'u_vignette',
        'u_skinSmooth', 'u_skinBright',
        'u_chromaEnabled', 'u_chromaColor', 'u_chromaSim', 'u_chromaSmooth',
      ];
      for (const n of names) {
        this.uniforms[n] = gl.getUniformLocation(prog, n);
      }
      this.ready = true;
    } catch {
      this.ready = false;
    }
  }

  /**
   * Process a video/image element on GPU and return the processed HTMLCanvasElement ready for fast blit.
   */
  processFrame(mediaEl, targetW, targetH, clip) {
    if (!this.ready) return null;
    const gl = this.gl;
    const w = Math.max(2, Math.min(1280, Math.round(targetW)));
    const h = Math.max(2, Math.min(1280, Math.round(targetH)));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    gl.viewport(0, 0, w, h);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mediaEl);

    const col = clip.color || {};
    const ck = clip.chromaKey || {};
    const [kr, kg, kb] = hexToNormRgb(ck.color || '#00ff00');

    gl.uniform1i(this.uniforms.u_tex, 0);
    gl.uniform2f(this.uniforms.u_texelSize, 1 / w, 1 / h);
    gl.uniform1f(this.uniforms.u_exposure, Number(col.exposure || 0));
    gl.uniform1f(this.uniforms.u_contrast, Number(col.contrast || 0));
    gl.uniform1f(this.uniforms.u_saturation, Number(col.saturation || 0));
    gl.uniform1f(this.uniforms.u_temperature, Number(col.temperature || 0));
    gl.uniform1f(this.uniforms.u_tint, Number(col.tint || 0));
    gl.uniform1f(this.uniforms.u_sharpness, Number(col.sharpness || 0));
    gl.uniform1f(this.uniforms.u_vignette, Number(col.vignette || 0));
    gl.uniform1f(this.uniforms.u_skinSmooth, Number(col.skinSmooth || 0));
    gl.uniform1f(this.uniforms.u_skinBright, Number(col.skinBright || 0));
    gl.uniform1i(this.uniforms.u_chromaEnabled, ck.enabled ? 1 : 0);
    gl.uniform3f(this.uniforms.u_chromaColor, kr, kg, kb);
    gl.uniform1f(this.uniforms.u_chromaSim, Number(ck.similarity ?? 28));
    gl.uniform1f(this.uniforms.u_chromaSmooth, Number(ck.smoothness ?? 12));

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return this.canvas;
  }
}

let singleton = null;
export function getGPUProcessor() {
  if (!singleton) singleton = new ClipForgeGPUProcessor();
  return singleton;
}
