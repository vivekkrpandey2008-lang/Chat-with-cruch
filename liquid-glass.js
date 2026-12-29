/*
 * dashersw/liquid-glass-js @ 78cb6ccb0b9987bb60a88b14ccbd13a9e6e8ab2a
 * Adapted from container.js to produce an RG displacement field for a live
 * CSS backdrop instead of capturing the page and resampling every frame.
MIT License

Copyright (c) 2025 Armagan Amcalar

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
(() => {
  class DockGlass {
    constructor(){
      this.canvas=document.createElement('canvas')
      const gl=this.gl=this.canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,powerPreference:'low-power'})
      if(!gl)return
      const vsSource=`
        attribute vec2 a_position;
        varying vec2 v_texcoord;
        void main(){
          gl_Position=vec4(a_position,0.,1.);
          v_texcoord=vec2(.5)+a_position*vec2(.5,-.5);
        }
      `
      const fsSource=`
        precision highp float;
        uniform vec2 u_resolution;
        uniform float u_borderRadius;
        uniform float u_edgeIntensity, u_rimIntensity, u_rippleEffect;
        const float u_warp=0., u_baseIntensity=0., u_edgeDistance=.19;
        const float u_rimDistance=.55, u_baseDistance=.1, u_cornerBoost=.04;
        varying vec2 v_texcoord;
      // Function to calculate distance from pill edge (capsule shape)
      float pillDistance(vec2 coord, vec2 size, float radius) {
        vec2 center = size * 0.5;
        vec2 pixelCoord = coord * size;

        // Proper capsule: line segment with radius
        // The capsule axis runs horizontally from (radius, center.y) to (size.x - radius, center.y)
        vec2 capsuleStart = vec2(radius, center.y);
        vec2 capsuleEnd = vec2(size.x - radius, center.y);

        // Project point onto the capsule axis (line segment)
        vec2 capsuleAxis = capsuleEnd - capsuleStart;
        float capsuleLength = length(capsuleAxis);

        if (capsuleLength > 0.0) {
          vec2 toPoint = pixelCoord - capsuleStart;
          float t = clamp(dot(toPoint, capsuleAxis) / dot(capsuleAxis, capsuleAxis), 0.0, 1.0);
          vec2 closestPointOnAxis = capsuleStart + t * capsuleAxis;
          return length(pixelCoord - closestPointOnAxis) - radius;
        } else {
          // Degenerate case: just a circle
          return length(pixelCoord - center) - radius;
        }
      }


      void main(){
        vec2 coord=v_texcoord;
        float distFromEdgeShape;
        vec2 shapeNormal;
          distFromEdgeShape = -pillDistance(coord, u_resolution, u_borderRadius);

          // Calculate normal for pill shape
          vec2 center = vec2(0.5, 0.5);
          vec2 pixelCoord = coord * u_resolution;
          vec2 capsuleStart = vec2(u_borderRadius, center.y * u_resolution.y);
          vec2 capsuleEnd = vec2(u_resolution.x - u_borderRadius, center.y * u_resolution.y);
          vec2 capsuleAxis = capsuleEnd - capsuleStart;
          float capsuleLength = length(capsuleAxis);

          if (capsuleLength > 0.0) {
            vec2 toPoint = pixelCoord - capsuleStart;
            float t = clamp(dot(toPoint, capsuleAxis) / dot(capsuleAxis, capsuleAxis), 0.0, 1.0);
            vec2 closestPointOnAxis = capsuleStart + t * capsuleAxis;
            vec2 normalDir = pixelCoord - closestPointOnAxis;
            shapeNormal = length(normalDir) > 0.0 ? normalize(normalDir) : vec2(0.0, 1.0);
          } else {
            shapeNormal = normalize(coord - center);
          }
        distFromEdgeShape = max(distFromEdgeShape, 0.0);

        float distFromLeft = coord.x;
        float distFromRight = 1.0 - coord.x;
        float distFromTop = coord.y;
        float distFromBottom = 1.0 - coord.y;
        float distFromEdge = distFromEdgeShape / min(u_resolution.x, u_resolution.y);

        // Smooth glass refraction using shape-aware normal
        float normalizedDistance = distFromEdge * min(u_resolution.x, u_resolution.y);
        float baseIntensity = 1.0 - exp(-normalizedDistance * u_baseDistance);
        float edgeIntensity = exp(-normalizedDistance * u_edgeDistance);
        float rimIntensity = exp(-normalizedDistance * u_rimDistance);

        // Apply center warping only if warp is enabled, keep edge and rim effects always
        float baseComponent = u_warp > 0.5 ? baseIntensity * u_baseIntensity : 0.0;
        float totalIntensity = baseComponent + edgeIntensity * u_edgeIntensity + rimIntensity * u_rimIntensity;

        vec2 baseRefraction = shapeNormal * totalIntensity;

        float cornerProximityX = min(distFromLeft, distFromRight);
        float cornerProximityY = min(distFromTop, distFromBottom);
        float cornerDistance = max(cornerProximityX, cornerProximityY);
        float cornerNormalized = cornerDistance * min(u_resolution.x, u_resolution.y);

        float cornerBoost = exp(-cornerNormalized * 0.3) * u_cornerBoost;
        vec2 cornerRefraction = shapeNormal * cornerBoost;

        vec2 perpendicular = vec2(-shapeNormal.y, shapeNormal.x);
        float rippleEffect = sin(distFromEdge * 25.0) * u_rippleEffect * rimIntensity;
        vec2 textureRefraction = perpendicular * rippleEffect;

        vec2 totalRefraction = baseRefraction + cornerRefraction + textureRefraction;

        float band=smoothstep(0.,2.,normalizedDistance)*(1.-smoothstep(5.,11.,normalizedDistance));
        gl_FragColor=vec4(.5-.5*totalRefraction*band, .5, 1.);
      }`
      const program=this.program=this.createProgram(gl,vsSource,fsSource)
      if(!program)return
      gl.useProgram(program)
      const pos=gl.getAttribLocation(program,'a_position')
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
      gl.enableVertexAttribArray(pos)
      gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0)
    }
    render(w,h,inner){
      const {gl,canvas,program}=this
      if(!program||gl.isContextLost())return null
      canvas.width=w;canvas.height=h
      gl.viewport(0,0,w,h)
      const loc=name=>gl.getUniformLocation(program,'u_'+name)
      gl.uniform2f(loc('resolution'),w,h)
      gl.uniform1f(loc('borderRadius'),h/2)
      gl.uniform1f(loc('edgeIntensity'),inner ? 0.40:0.66)
      gl.uniform1f(loc('rimIntensity'),inner ? 0.19:0.27)
      gl.uniform1f(loc('rippleEffect'),inner ? 0.14:0.20)
      gl.drawArrays(gl.TRIANGLES,0,3)
      if(gl.getError()!==gl.NO_ERROR)return null
      return canvas.toDataURL()
    }
  createProgram(gl, vsSource, fsSource) {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, vsSource)
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fsSource)
    if (!vs || !fs) return null

    const program = gl.createProgram()
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(program))
      return null
    }

    return program
  }

  compileShader(gl, type, source) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('Shader compile error:', gl.getShaderInfoLog(shader))
      return null
    }
    return shader
  }
}

  let renderer
  window.dockGlassMap=(width,height,inner)=>{
    try {
      if(renderer===undefined)renderer=new DockGlass()
      return renderer?.render(width,height,inner)
    } catch {
      renderer=null
      return null
    }
  }
})()
