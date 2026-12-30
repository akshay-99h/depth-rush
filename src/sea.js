// The water itself: the backdrop you look into, and the surface seen from both
// sides. From below it is a bright rippling ceiling; from the deck it is open sea
// under the weather that is closing in.
import * as THREE from '../vendor/three.module.js';
import { water } from './reef.js';

const WAVES = /* glsl */ `
float sH(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float sN(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(sH(i),sH(i+vec2(1,0)),f.x),mix(sH(i+vec2(0,1)),sH(i+vec2(1,1)),f.x),f.y); }
float sF(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=sN(p)*a; p=p*2.03+5.; a*=.5; } return s; }
vec3 skyAt(vec3 d,float t,float storm){
  float y=max(d.y,0.);
  vec3 c=mix(mix(vec3(.72,.87,.93),vec3(.42,.47,.5),storm),mix(vec3(.13,.42,.72),vec3(.1,.13,.18),storm),pow(y,.55));
  vec2 p=d.xz/(y+.16); float k=smoothstep(mix(.52,.28,storm),.85,sF(p*.9+t*mix(.012,.05,storm)));
  c=mix(c,mix(vec3(1.,.98,.95),vec3(.16,.18,.22),storm),k*smoothstep(0.,.14,y)*.92);
  float s=max(dot(d,normalize(vec3(.35,.55,-.5))),0.); c+=vec3(1.,.86,.62)*(pow(s,12.)*.22+pow(s,420.)*2.)*(1.-storm);
  return c; }`;

export function createSea(scene) {
  const uniforms = { t: water.time, haze: { value: new THREE.Color() }, storm: { value: 0 }, eye: { value: 1 } };

  const dome = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 24), new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform vec3 haze; uniform float t,storm,eye; varying vec3 d; ${WAVES}
      void main(){ vec3 n=normalize(d), c;
        if(eye>0.){ c=mix(haze*.75,skyAt(vec3(n.x,max(n.y,.002),n.z),t,storm),smoothstep(-.3,-.12,n.y)); }
        else { c=haze*(1.+smoothstep(0.,.8,n.y)*.9)*(1.-smoothstep(0.,-.7,n.y)*.35); c+=haze*pow(max(n.y,0.),3.)*1.4; }
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }));
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);

  const geo = new THREE.PlaneGeometry(320, 320, 96, 96);
  geo.rotateX(-Math.PI / 2);
  // Closer together near the boat, where the waves can be seen.
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) for (const k of ['X', 'Z']) { const v = p[`get${k}`](i) / 160; p[`set${k}`](i, Math.sign(v) * Math.abs(v) ** 2 * 160); }
  const surface = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    vertexShader: `uniform float t,storm; varying vec3 w; void main(){ vec4 q=modelMatrix*vec4(position,1.); float far=smoothstep(60.,10.,length(q.xz));
      q.y+=(sin(q.x*.32+t*.8)*.13+sin(q.z*.41+t*.65+q.x*.12)*.12)*(1.+storm*.9)*far; w=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }`,
    fragmentShader: `uniform vec3 haze; uniform float t,storm,eye; varying vec3 w; ${WAVES}
      float hgt(vec2 p){ return sF(p*.55+vec2(t*.22,t*.12))+sF(p*1.4-vec2(t*.3,-t*.18))*.45; }
      void main(){ vec3 v=normalize(w-cameraPosition); float dist=length(w-cameraPosition), e=.09+dist*.004;
        float h=hgt(w.xz); vec3 n=normalize(vec3(h-hgt(w.xz+vec2(e,0.)),e*mix(2.6,1.5,storm)*(1.+dist*.02),h-hgt(w.xz+vec2(0.,e))));
        vec3 c; float a;
        if(eye>0.){ float f=pow(1.-max(dot(-v,n),0.),4.)*.92+.06; vec3 r=reflect(v,n); r.y=abs(r.y);
          vec3 body=mix(vec3(.03,.3,.4),vec3(.03,.12,.17),storm); c=mix(body+vec3(.04,.16,.15)*smoothstep(.55,1.1,h),skyAt(r,t,storm),f);
          c+=vec3(1.)*smoothstep(1.02,1.2,h)*.35; c=mix(c,skyAt(vec3(v.x,.015,v.z),t,storm),smoothstep(50.,150.,dist)); a=mix(.7,1.,max(f,smoothstep(16.,46.,dist))); }
        else { float up=max(v.y,0.), win=smoothstep(.42,.86,up+(h-.7)*.55); vec3 lit=mix(vec3(.75,.97,1.),vec3(.45,.55,.6),storm);
          float edge=smoothstep(.015,.3,up); c=mix(haze*(1.+edge*.4),lit,(win*.9+pow(max(h-.55,0.),2.)*1.5)*edge); a=smoothstep(75.,14.,dist)*mix(.25,.95,edge); }
        gl_FragColor=vec4(c,a);
        #include <colorspace_fragment>
      }`,
  }));
  surface.renderOrder = 5;
  surface.frustumCulled = false;
  scene.add(surface);

  return {
    update(camera, haze, storm) {
      uniforms.haze.value.copy(haze);
      uniforms.storm.value = storm;
      uniforms.eye.value = camera.position.y > 0.15 ? 1 : -1;
      dome.position.copy(camera.position);
    },
  };
}

/** A soft blue room for metal, glass and wet rubber to reflect. */
export function waterReflections(renderer) {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec3 d; void main(){ vec3 n=normalize(d); vec3 c=mix(vec3(.05,.16,.26),vec3(.3,.62,.78),smoothstep(-.4,.6,n.y)); c+=vec3(1.4,1.7,1.7)*smoothstep(.72,.95,n.y); c+=vec3(.5,.42,.3)*smoothstep(-.4,-.9,n.y); gl_FragColor=vec4(c,1.); }',
  })));
  const pmrem = new THREE.PMREMGenerator(renderer), map = pmrem.fromScene(room, 0.03).texture;
  pmrem.dispose();
  return map;
}
