// GLSL ES 3.00 shader library — physically based wasteland renderer.
(function (MM) {
  'use strict';

  const NOISE = `
float hash21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float a=hash21(i), b=hash21(i+vec2(1,0)), c=hash21(i+vec2(0,1)), d=hash21(i+vec2(1,1));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y)*2.0-1.0; }
float fbm2(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<4;i++){ s+=vnoise(p)*a; p=p*2.03+vec2(1.7,9.2); a*=0.5; } return s; }
float hash31(vec3 p){ p=fract(p*0.1031); p+=dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z); }
float vnoise3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float a=hash31(i), b=hash31(i+vec3(1,0,0)), c=hash31(i+vec3(0,1,0)), d=hash31(i+vec3(1,1,0));
  float e=hash31(i+vec3(0,0,1)), g=hash31(i+vec3(1,0,1)), h=hash31(i+vec3(0,1,1)), k=hash31(i+vec3(1,1,1));
  return mix(mix(mix(a,b,f.x),mix(c,d,f.x),f.y),mix(mix(e,g,f.x),mix(h,k,f.x),f.y),f.z)*2.0-1.0; }
float fbm3(vec3 p){ float s=0.0,a=0.5; for(int i=0;i<3;i++){ s+=vnoise3(p)*a; p=p*2.02+vec3(3.1,1.7,5.3); a*=0.5; } return s; }
// Animated wave-front interference -> sharp caustic filaments.
float caustic(vec2 p, float t){
  float c=0.0;
  float warp=vnoise(p*0.55+vec2(t*0.08,-t*0.06))*1.5;
  for(int i=0;i<3;i++){
    float fi=float(i);
    vec2 d=vec2(cos(fi*2.1+t*0.31), sin(fi*1.7-t*0.27));
    float w=sin(dot(p,d)*(2.4+fi*0.65)+t*(1.15+fi*0.38)+warp);
    c+=1.0-abs(w);
  }
  c/=3.0;
  return pow(clamp(c,0.0,1.0),6.0);
}
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
`;

  // Analytic desert sky used both for the background and image-based reflections.
  const SKYFN = `
vec3 envSky(vec3 dir, vec3 sunDir, vec3 sunCol, float storm, float time){
  float y=clamp(dir.y,-1.0,1.0);
  vec3 hor=vec3(0.74,0.40,0.22)*(1.0-storm*0.18);
  vec3 zen=mix(vec3(0.12,0.21,0.38),vec3(0.34,0.22,0.15),storm);
  vec3 gnd=vec3(0.22,0.13,0.08);
  vec3 c=y>=0.0 ? mix(hor,zen,pow(y,0.46)) : mix(hor,gnd,smoothstep(0.0,-0.35,y));
  // Drifting desert clouds.
  if(y>0.02){
    vec2 uv=dir.xz/(y+0.35);
    float t=time*0.012;
    float cl=fbm2(uv*0.55+vec2(t, t*0.35));
    float cl2=fbm2(uv*1.2+vec2(t*1.6, -t*0.4)+cl*0.4);
    float m=smoothstep(0.08,0.52, cl*0.75+cl2*0.35);
    m*=smoothstep(0.02,0.25,y)*smoothstep(0.75,0.18,y);
    vec3 cloudCol=mix(vec3(0.82,0.72,0.58), vec3(1.0,0.86,0.72), clamp(dot(normalize(sunDir),vec3(0,1,0))*0.6+0.4,0.0,1.0));
    cloudCol*=0.85+0.25*max(dot(dir,normalize(sunDir)),0.0);
    c=mix(c, cloudCol*(1.0-storm*0.45), m*0.55*(1.0-storm*0.6));
  }
  float sd=max(dot(dir,normalize(sunDir)),0.0);
  c+=sunCol*(pow(sd,48.0)*0.42+pow(sd,900.0)*4.5);
  return c;
}
`;

  // 9-tap rotated Poisson PCF for soft directional shadows.
  const SHADOW_FN = `
const vec2 POISSON[9]=vec2[9](
  vec2(0.0,0.0),vec2(-0.942,-0.399),vec2(0.945,-0.411),
  vec2(-0.226,0.916),vec2(0.327,0.942),vec2(-0.852,0.287),
  vec2(0.865,0.358),vec2(-0.371,-0.168),vec2(0.412,0.168));
float shadowPCF(sampler2D sm, vec4 lightPos, vec2 texel, float radius){
  vec3 p=lightPos.xyz/lightPos.w*0.5+0.5;
  if(p.x<0.0||p.x>1.0||p.y<0.0||p.y>1.0||p.z>1.0) return 1.0;
  float a=ign(gl_FragCoord.xy)*6.28318, c=cos(a), s=sin(a);
  mat2 rot=mat2(c,-s,s,c);
  const float bias=0.0014;
  float sum=0.0;
  for(int i=0;i<9;i++){
    vec2 o=(rot*POISSON[i])*texel*radius;
    sum += (p.z-bias <= texture(sm,p.xy+o).r) ? 1.0 : 0.0;
  }
  return sum/9.0;
}
`;

  const FULLSCREEN_VS = `#version 300 es
out vec2 vUV;
void main(){
  vec2 p=vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2));
  vUV=p;
  gl_Position=vec4(p*2.0-1.0,0.0,1.0);
}`;

  const SHADOW_VS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uModel, uLightVP;
void main(){ gl_Position=uLightVP*uModel*vec4(aPos,1.0); }`;

  const SHADOW_FS = `#version 300 es
precision highp float;
void main(){}`;

  const PBR_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUV;
layout(location=3) in vec3 aTangent;
uniform mat4 uModel, uViewProj;
uniform float uTime, uWave;
out vec3 vWorldPos, vNormal, vTangent;
out vec2 vUV;
void main(){
  vec3 pos=aPos, nrm=aNormal;
  // Animated cloth: flag ripples from the pole outward with wind-driven waves.
  if(uWave>0.001){
    float u=clamp(aUV.x,0.0,1.0), v=clamp(aUV.y,0.0,1.0);
    float amp=u*u*uWave;
    float w1=sin(uTime*7.4-u*6.4+v*0.9);
    float w2=sin(uTime*12.1-u*10.5-v*1.5);
    float w3=sin(uTime*4.8-u*3.2+v*2.3);
    pos.z+=(w1*0.78+w2*0.26+w3*0.18)*amp;
    pos.y+=(sin(uTime*6.2-u*4.1)*0.22+sin(uTime*9.7-u*7.8)*0.08)*amp;
    nrm=normalize(nrm+vec3((w1*0.42+w2*0.18)*uWave*u,(w3*0.24)*uWave*u,0.0));
  }
  vec4 w=uModel*vec4(pos,1.0);
  vWorldPos=w.xyz;
  mat3 nm=mat3(uModel);
  vNormal=normalize(nm*nrm);
  vTangent=normalize(nm*aTangent);
  vUV=aUV;
  gl_Position=uViewProj*w;
}`;

  const PBR_FS = `#version 300 es
precision highp float;
${NOISE}
${SKYFN}
${SHADOW_FN}
in vec3 vWorldPos, vNormal, vTangent;
in vec2 vUV;
out vec4 fragColor;

uniform sampler2D uAlbedo, uNormalMap, uRoughMap, uAOMap, uShadowMap;
uniform sampler2D uRockAlbedo, uRockNormal, uRockRough, uRockAO;
uniform sampler2D uSaltAlbedo, uSaltNormal, uSaltRough, uSaltAO;
uniform sampler2D uTrackMap;
uniform mat4 uLightVP;
uniform vec2 uShadowTexel;
uniform vec3 uCamPos, uSunDir, uSunColor, uTint, uEmissive;
uniform vec4 uPointPos[4], uPointCol[4];
uniform vec3 uSpotPos, uSpotDir;
uniform vec4 uSpotCol;
uniform float uUVScale, uMetallic, uSSS, uRim, uShadowSoft, uTime, uWaterLevel, uStorm;
uniform float uIsTerrain, uDetailStrength;
uniform float uUseNormal, uUseRough, uUseAO, uUseShadow, uUseSSS, uUseRim, uUseNoise, uUseCaustics, uClipWater;

const float PI=3.14159265;

float D_GGX(float NoH,float a){ float a2=a*a; float d=NoH*NoH*(a2-1.0)+1.0; return a2/(PI*d*d+1e-5); }
float G_Smith(float NoV,float NoL,float a){
  float k=(a+1.0)*(a+1.0)/8.0;
  return (NoV/(NoV*(1.0-k)+k))*(NoL/(NoL*(1.0-k)+k));
}
vec3 F_Schlick(float VoH,vec3 F0){ return F0+(1.0-F0)*pow(1.0-VoH,5.0); }

vec3 envAmbient(vec3 n, vec3 sunDir, vec3 sunCol, float storm){
  float y=n.y*0.5+0.5;
  vec3 hor=vec3(0.74,0.40,0.22)*(1.0-storm*0.18);
  vec3 zen=mix(vec3(0.12,0.21,0.38),vec3(0.34,0.22,0.15),storm);
  vec3 gnd=vec3(0.22,0.13,0.08);
  return mix(gnd,mix(hor,zen,pow(max(n.y,0.0),0.46)),smoothstep(-0.2,0.15,n.y))
    +sunCol*max(dot(n,sunDir),0.0)*0.03;
}
float detailH(vec3 p){
  float s=0.0,a=0.5;
  for(int i=0;i<2;i++){ s+=vnoise(p.xz*(0.95+float(i)*2.6))*a; a*=0.5; }
  return s*0.75+vnoise(p.xz*5.2)*0.18;
}
vec3 bumpNormal(vec3 N, vec3 p, float strength){
  float h=detailH(p);
  vec3 dpdx=dFdx(p), dpdy=dFdy(p);
  float dhdx=dFdx(h), dhdy=dFdy(h);
  vec3 r1=cross(dpdy,N), r2=cross(N,dpdx);
  float det=dot(dpdx,r1);
  return normalize(abs(det)*N-strength*sign(det)*(dhdx*r1+dhdy*r2));
}

vec3 directBRDF(vec3 N,vec3 V,vec3 L,vec3 radiance,vec3 albedo,float rough,float metal,float shadow){
  float NoV=max(dot(N,V),0.001), NoL=max(dot(N,L),0.0);
  if(NoL<=0.0) return vec3(0.0);
  vec3 H=normalize(V+L);
  float NoH=max(dot(N,H),0.0), VoH=max(dot(V,H),0.0);
  float a=rough*rough;
  vec3 F0=mix(vec3(0.04),albedo,metal);
  vec3 F=F_Schlick(VoH,F0);
  vec3 spec=(D_GGX(NoH,a)*G_Smith(NoV,NoL,a)*F)/(4.0*NoV*NoL+0.001);
  vec3 kD=(1.0-F)*(1.0-metal);
  return (kD*albedo/PI+spec)*radiance*NoL*shadow;
}

void main(){
  if(uClipWater>0.5 && vWorldPos.y < uWaterLevel-0.04) discard;

  vec2 uv=vUV*uUVScale;
  vec3 albedo=texture(uAlbedo,uv).rgb*uTint;
  vec3 N=normalize(vNormal);
  vec3 geoN=N;
  vec3 T=normalize(vTangent-N*dot(N,vTangent));
  vec3 B=normalize(cross(N,T));
  if(uUseNormal>0.5){
    vec3 nm=texture(uNormalMap,uv).xyz*2.0-1.0;
    N=normalize(T*nm.x+B*nm.y+N*nm.z);
  }
  float rough=uUseRough>0.5 ? texture(uRoughMap,uv).r : 0.72;
  float ao=uUseAO>0.5 ? texture(uAOMap,uv).r : 1.0;

  // Terrain material splatting: exposed strata rock on slopes, salt crust at the shore,
  // graded circuit road with tire ruts, and wind-rippled aeolian sand.
  float camDist=length(uCamPos-vWorldPos);
  vec4 tm=vec4(0.0);
  if(uIsTerrain>0.5){
    tm=texture(uTrackMap,vWorldPos.xz/460.0+0.5);
    float macro=fbm2(vWorldPos.xz*0.017);
    float slope=1.0-clamp(geoN.y,0.0,1.0);
    float rockMask=smoothstep(0.26,0.62,slope+macro*0.22)*(1.0-tm.r*0.85);
    float shore=vWorldPos.y-uWaterLevel;
    float saltMask=(1.0-smoothstep(0.1,2.6,shore))*smoothstep(-3.0,-0.2,shore)*(0.65+0.35*fbm2(vWorldPos.xz*0.09));
    vec2 uvR=vWorldPos.xz*0.16, uvS=vWorldPos.xz*0.11;
    if(rockMask>0.01){
      vec3 rockCol=texture(uRockAlbedo,uvR).rgb;
      vec3 rockNm=texture(uRockNormal,uvR).xyz*2.0-1.0;
      float rockR=texture(uRockRough,uvR).r, rockAO=texture(uRockAO,uvR).r;
      albedo=mix(albedo,rockCol,rockMask);
      if(uUseNormal>0.5) N=normalize(mix(N,normalize(T*rockNm.x+B*rockNm.y+N*rockNm.z),rockMask));
      rough=mix(rough,rockR,rockMask);
      ao=mix(ao,rockAO,rockMask);
    }
    float saltW=saltMask*0.85;
    if(saltW>0.01){
      vec3 saltCol=texture(uSaltAlbedo,uvS).rgb;
      vec3 saltNm=texture(uSaltNormal,uvS).xyz*2.0-1.0;
      float saltR=texture(uSaltRough,uvS).r, saltAO=texture(uSaltAO,uvS).r;
      albedo=mix(albedo,saltCol,saltW);
      if(uUseNormal>0.5) N=normalize(mix(N,normalize(T*saltNm.x+B*saltNm.y+N*saltNm.z),saltW));
      rough=mix(rough,saltR,saltW);
      ao=mix(ao,saltAO,saltW);
    }
    // Dune stratification: sun-bleached crests, iron-rich shadowed troughs.
    albedo*=0.78+0.34*(macro*0.5+0.5);
    albedo*=0.90+0.26*clamp(vWorldPos.y*0.035+0.4,0.0,1.0);
    ao*=1.0-smoothstep(0.15,0.7,slope)*0.28;

    // World-space wind ripples with analytic slope shading, faded by distance.
    vec2 wind=vec2(0.866,0.5), crossW=vec2(-0.5,0.866);
    float wu=dot(vWorldPos.xz,wind), wv=dot(vWorldPos.xz,crossW);
    float warp=fbm2(vec2(wu,wv)*0.055)*1.7;
    float rp=(wv+warp)*1.35;
    float rip=sin(rp)+0.32*sin(rp*2.7+0.6);
    float ripD=cos(rp)*1.35+0.32*2.7*cos(rp*2.7+0.6);
    float detailFade=(1.0-smoothstep(18.0,115.0,camDist))*(1.0-tm.r*0.92)*(1.0-rockMask*0.8);
    if(uUseNoise>0.5 && detailFade>0.01){
      N=normalize(N+vec3(crossW.x,0.0,crossW.y)*ripD*0.062*detailFade);
      albedo*=1.0+rip*0.085*detailFade;
      rough=clamp(rough+rip*0.035*detailFade,0.05,1.0);
    }

    // Compacted graded circuit: dark mineral dust, two tire ruts, gravel shoulders
    // and weathered amber chevrons / edge dashes that guide the lap.
    float road=tm.r;
    albedo=mix(albedo,albedo*vec3(0.58,0.53,0.47)+vec3(0.045,0.032,0.020),road*0.88);
    albedo*=1.0-tm.g*0.26;
    albedo=mix(albedo,vec3(0.74,0.40,0.14)*(0.85+0.3*macro),tm.b*0.72);
    rough=mix(rough,0.86,road*0.55);
    rough=mix(rough,0.56,tm.g*0.45);
    ao*=1.0-tm.g*0.20-tm.a*0.10;
    float gravel=fbm2(vWorldPos.xz*1.9);
    albedo*=1.0+gravel*0.14*tm.a;

    float wet=1.0-smoothstep(0.0,1.2,shore);
    albedo*=mix(1.0,0.52,wet);
    rough=mix(rough,0.22,wet*0.85);
  }

  // Feature 1: multi-scale world-space noise breaks up texture tiling.
  if(uUseNoise>0.5){
    float micro=fbm2(vWorldPos.xz*0.42+vWorldPos.y*0.15);
    float grainScale=uIsTerrain>0.5 ? (1.0-smoothstep(14.0,70.0,camDist)) : 1.0;
    albedo*=0.90+0.20*(micro*0.5+0.5)*grainScale;
    rough=clamp(rough+micro*0.05*grainScale,0.05,1.0);
    float detail=uDetailStrength*(uIsTerrain>0.5 ? (1.0-tm.r*0.8)*grainScale : 1.0);
    if(detail>0.01) N=bumpNormal(N,vWorldPos,detail);
  }

  vec3 V=normalize(uCamPos-vWorldPos);
  vec3 L=normalize(uSunDir);
  float shadow=1.0;
  if(uUseShadow>0.5){
    shadow=shadowPCF(uShadowMap,uLightVP*vec4(vWorldPos+geoN*0.08,1.0),uShadowTexel,uShadowSoft);
  }

  // Sun direct lighting + analytic sky IBL (image-based reflections for metal and glass).
  vec3 color=directBRDF(N,V,L,uSunColor,albedo,rough,uMetallic,shadow);
  vec3 env=envSky(reflect(-V,N),L,uSunColor,uStorm,uTime);
  vec3 F0=mix(vec3(0.04),albedo,uMetallic);
  float NoV=max(dot(N,V),0.001);
  color+=env*F_Schlick(NoV,F0)*(1.0-rough*0.72)*0.75;
  color+=envAmbient(N,L,uSunColor,uStorm)*albedo*(1.0-uMetallic)*0.34*ao*ao;
  color*=mix(0.72,1.0,ao);

  // Local point lights (burning barrels, nitro exhaust glow, beacons).
  vec3 specTint=mix(vec3(0.06),albedo,uMetallic);
  float shin=mix(96.0,6.0,rough);
  for(int i=0;i<4;i++){
    vec3 lp=uPointPos[i].xyz-vWorldPos;
    float d=length(lp);
    float rad=uPointPos[i].w;
    if(d<rad){
      vec3 Pl=lp/max(d,0.001);
      float att=uPointCol[i].w*pow(clamp(1.0-d/rad,0.0,1.0),2.0)/(1.0+d*d*0.05);
      float nl=max(dot(N,Pl),0.0);
      float sp=pow(max(dot(N,normalize(V+Pl)),0.0),shin);
      color+=(albedo*(1.0-uMetallic)*nl*0.32+specTint*sp*(1.0-rough)*0.8)*uPointCol[i].rgb*att;
    }
  }
  // Headlight spot cone from the interceptor.
  vec3 sl=uSpotPos-vWorldPos;
  float sd=length(sl);
  if(sd<uSpotCol.w){
    vec3 sL=sl/max(sd,0.001);
    float cone=smoothstep(0.82,0.95,dot(-sL,normalize(uSpotDir)));
    float att=uSpotCol.w*cone/(1.0+sd*sd*0.035)*pow(clamp(1.0-sd/85.0,0.0,1.0),1.2);
    float nl=max(dot(N,sL),0.0);
    float sp=pow(max(dot(N,normalize(V+sL)),0.0),shin);
    color+=(albedo*(1.0-uMetallic)*nl*0.32+specTint*sp*(1.0-rough)*0.8)*vec3(1.0,0.86,0.64)*att*1.4;
  }

  // Feature 6: subsurface scattering (wrap diffuse + back-lit translucency).
  if(uUseSSS>0.5 && uSSS>0.001){
    float wrap=max((dot(N,L)+0.55)/1.55,0.0);
    vec3 backDir=normalize(-L+N*0.38);
    float trans=pow(max(dot(V,backDir),0.0),3.0);
    vec3 sssTint=albedo*vec3(1.38,0.70,0.36);
    color+=sssTint*uSunColor*(wrap*0.30+trans*1.15)*uSSS*(0.35+0.65*shadow);
  }

  // Feature 9: fresnel rim light (warm sun side + cool sky side).
  if(uUseRim>0.5){
    float fr=pow(1.0-NoV,3.4);
    float sunSide=clamp(dot(N,L)*0.5+0.5,0.0,1.0);
    vec3 rimCol=mix(vec3(0.36,0.56,0.82),vec3(1.30,0.60,0.20),sunSide);
    color+=rimCol*fr*uRim*(0.55+0.45*shadow);
  }

  // Feature 8: caustics refracted onto submerged terrain.
  if(uUseCaustics>0.5 && vWorldPos.y<uWaterLevel){
    float depth=uWaterLevel-vWorldPos.y;
    float c=caustic(vWorldPos.xz*0.32+uTime*0.05,uTime);
    float c2=caustic(vWorldPos.xz*0.19-vec2(uTime*0.04,0.0),uTime*0.8+2.0);
    color+=vec3(0.60,0.86,0.74)*(c*1.0+c2*0.55)*exp(-depth*0.32)*shadow;
  }

  // Aerial perspective haze tinted to the horizon.
  float dist=length(uCamPos-vWorldPos);
  float haze=1.0-exp(-dist*(0.00075+uStorm*0.004));
  vec3 hazeCol=envSky(normalize(vWorldPos-uCamPos),L,uSunColor,uStorm,uTime)*0.55;
  color=mix(color,hazeCol,haze*0.38);

  // Feature 11: HDR emissive surfaces — red tail/brake clusters, headlights,
  // checkpoint beacons and glowing barrel coals feed the bloom pass.
  color+=uEmissive;

  fragColor=vec4(color,1.0);
}`;

  const SKY_FS = `#version 300 es
precision highp float;
${NOISE}
${SKYFN}
in vec2 vUV;
out vec4 fragColor;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos, uSunDir, uSunColor;
uniform float uTime, uStorm;
void main(){
  vec4 farP=uInvViewProj*vec4(vUV*2.0-1.0,1.0,1.0);
  vec3 dir=normalize(farP.xyz/farP.w-uCamPos);
  vec3 col=envSky(dir,uSunDir,uSunColor,uStorm,uTime);
  // Layered dust haze at the horizon + high wind-sheared storm clouds.
  float band=exp(-pow((dir.y-0.02)*6.0,2.0));
  col=mix(col,vec3(0.78,0.44,0.22)*(1.0+uStorm*0.22),band*(0.26+uStorm*0.45));
  vec2 cp=dir.xz/(max(dir.y,0.05)+0.16)*1.7+vec2(uTime*0.010,-uTime*0.004);
  float clouds=fbm2(cp)+fbm2(cp*2.3+vec2(4.2,1.7))*0.35;
  float mask=smoothstep(0.02,0.28,clouds)*smoothstep(0.01,0.18,dir.y)*(1.0-smoothstep(0.55,1.0,dir.y));
  vec3 cloudDark=vec3(0.22,0.16,0.16);
  vec3 cloudLit=vec3(0.96,0.62,0.34)*(1.0+uStorm*0.12);
  float lit=pow(max(dot(dir,normalize(uSunDir)),0.0),2.0);
  col=mix(col,mix(cloudDark,cloudLit,0.35+0.65*lit),mask*(0.55+uStorm*0.25));
  col*=0.995+0.01*vnoise(dir.xy*140.0);
  fragColor=vec4(col,1.0);
}`;

  // Features 7 & 8: wave geometry, planar reflection, real screen-space refraction,
  // Beer-Lambert absorption, Fresnel, foam and caustic sparkle.
  const WATER_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUV;
layout(location=3) in vec3 aTangent;
uniform mat4 uViewProj, uReflVP;
uniform float uTime;
out vec3 vWorldPos;
out vec4 vReflCoord;
out vec2 vUV;
void main(){
  vec3 p=aPos;
  p.y+=sin(p.x*0.36+uTime*1.25)*0.07+sin(p.z*0.48-uTime*0.95)*0.055;
  vWorldPos=p;
  vUV=aUV;
  vReflCoord=uReflVP*vec4(p,1.0);
  gl_Position=uViewProj*vec4(p,1.0);
}`;

  const WATER_FS = `#version 300 es
precision highp float;
${NOISE}
${SKYFN}
in vec3 vWorldPos;
in vec4 vReflCoord;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uReflection, uDepthMap, uRefraction;
uniform vec3 uCamPos, uSunDir, uSunColor;
uniform vec2 uResolution;
uniform float uTime, uWaterLevel, uUseReflection, uUseCaustics, uUseNoise, uStorm;

vec3 waveNormal(vec2 p,float t){
  float e=0.14;
  float h0=fbm2(p*0.42+vec2(t*0.16,-t*0.11))+sin(p.x*1.5+t*1.3)*0.07+sin(p.y*1.9-t*1.0)*0.06;
  float hx=fbm2((p+vec2(e,0.0))*0.42+vec2(t*0.16,-t*0.11))+sin((p.x+e)*1.5+t*1.3)*0.07+sin(p.y*1.9-t*1.0)*0.06;
  float hz=fbm2((p+vec2(0.0,e))*0.42+vec2(t*0.16,-t*0.11))+sin(p.x*1.5+t*1.3)*0.07+sin((p.y+e)*1.9-t*1.0)*0.06;
  return normalize(vec3((h0-hx)/e,1.0,(h0-hz)/e));
}

void main(){
  float depth=texture(uDepthMap,vUV).r*6.0;
  if(depth<0.03) discard;
  vec2 screenUV=gl_FragCoord.xy/uResolution;
  vec3 N=waveNormal(vWorldPos.xz,uTime);
  N.xz*=(uUseNoise>0.5)?0.62:0.16;
  N=normalize(N);
  vec3 V=normalize(uCamPos-vWorldPos);
  vec3 L=normalize(uSunDir);
  vec3 H=normalize(V+L);
  float NoV=max(dot(N,V),0.001);
  float fres=0.02+0.98*pow(1.0-NoV,5.0);

  // Refracted submerged floor (screen-space copy of the scene before water).
  vec2 rUV=clamp(screenUV+N.xz*0.035*clamp(depth,0.2,2.0),0.002,0.998);
  vec3 floorCol=texture(uRefraction,rUV).rgb;
  vec3 absorb=exp(-depth*vec3(0.42,0.19,0.16));
  vec3 waterCol=floorCol*absorb+vec3(0.012,0.050,0.052)*(1.0-absorb);

  float ca=0.0;
  if(uUseCaustics>0.5){
    ca=caustic(vWorldPos.xz*0.34+uTime*0.06,uTime)+caustic(vWorldPos.xz*0.21-uTime*0.04,uTime*0.75+1.7)*0.6;
    waterCol+=vec3(0.20,0.46,0.38)*ca*exp(-depth*0.22);
  }

  // Mirrored scene + analytic sky at grazing angles.
  vec3 refl=envSky(reflect(-V,N),L,uSunColor,uStorm,uTime);
  if(uUseReflection>0.5){
    vec2 uv=vReflCoord.xy/vReflCoord.w*0.5+0.5+N.xz*0.055;
    if(uv.x>0.001&&uv.x<0.999&&uv.y>0.001&&uv.y<0.999)
      refl=mix(refl,texture(uReflection,uv).rgb,0.88);
  }
  vec3 col=mix(waterCol,refl,clamp(fres*0.94+0.06,0.0,0.96));

  // Sun glitter specular (sharp + broad lobes)
  float NoH=max(dot(N,H),0.0);
  col+=uSunColor*(pow(NoH,420.0)*6.0+pow(NoH,48.0)*0.45);
  // Organic foam fringe at the shore
  float foamNoise=fbm2(vWorldPos.xz*0.9+uTime*0.22)*0.5+0.5;
  float foam=(1.0-smoothstep(0.02,0.65,depth))*smoothstep(0.25,0.75,foamNoise);
  col=mix(col,vec3(0.72,0.68,0.58),foam*0.70);
  col=mix(col,vec3(0.52,0.34,0.22),uStorm*0.10);
  fragColor=vec4(col,1.0);
}`;

  // Feature 10: occasional dust storm. Half-res raymarch outputs inscatter + transmittance.
  const FOG_FS = `#version 300 es
precision highp float;
${NOISE}
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uSceneDepth, uShadowMap;
uniform mat4 uInvViewProj, uLightVP;
uniform vec3 uCamPos, uSunDir, uSunColor;
uniform float uTime, uStorm, uUseFog, uWaterLevel;

void main(){
  if(uUseFog<0.5){ fragColor=vec4(0.0,0.0,0.0,1.0); return; }
  float d=texture(uSceneDepth,vUV).r;
  vec4 wp=uInvViewProj*vec4(vUV*2.0-1.0,d*2.0-1.0,1.0);
  vec3 ray=wp.xyz/wp.w-uCamPos;
  float dist=min(length(ray),140.0);
  vec3 rd=normalize(ray);
  vec3 L=normalize(uSunDir);
  float cosT=dot(rd,L);
  float g=0.66;
  float phase=(1.0-g*g)/(4.0*3.14159*pow(1.0+g*g-2.0*g*cosT,1.5));

  const int STEPS=8;
  float stepLen=dist/float(STEPS);
  float jitter=ign(gl_FragCoord.xy+fract(uTime)*37.0);
  float baseDensity=0.00045+uStorm*0.0078;
  vec3 scatter=vec3(0.0);
  float T=1.0;
  for(int i=0;i<STEPS;i++){
    float t=(float(i)+jitter)*stepLen;
    vec3 pos=uCamPos+rd*t;
    float height=exp(-max(pos.y-uWaterLevel,0.0)*0.055);
    float n=fbm3(pos*0.036+vec3(uTime*0.11,uTime*0.015,-uTime*0.08));
    float dens=baseDensity*height*(0.45+0.90*(n*0.5+0.5));
    if(dens<0.00001) continue;
    vec4 lp=uLightVP*vec4(pos,1.0);
    vec3 sp=lp.xyz/lp.w*0.5+0.5;
    float sh=(sp.x>0.0&&sp.x<1.0&&sp.y>0.0&&sp.y<1.0&&sp.z<1.0)
      ? ((sp.z-0.003<=texture(uShadowMap,sp.xy).r)?1.0:0.0) : 1.0;
    vec3 sunScatter=uSunColor*(0.08+sh*(0.32+phase*2.0));
    vec3 ambScatter=vec3(0.30,0.19,0.12)*(1.0+uStorm*0.40);
    float stepT=exp(-dens*stepLen);
    scatter+=T*(1.0-stepT)*(sunScatter*0.78+ambScatter*0.35);
    T*=stepT;
  }
  fragColor=vec4(scatter,T);
}`;

  const BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uTex, uFog;
uniform float uThreshold;
void main(){
  vec4 fog=texture(uFog,vUV);
  vec3 c=texture(uTex,vUV).rgb*fog.a+fog.rgb;
  float l=dot(c,vec3(0.2126,0.7152,0.0722));
  float k=max(l-uThreshold,0.0);
  fragColor=vec4(c*(k/max(l,1e-4)),1.0);
}`;

  const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uDir;
void main(){
  vec3 c=texture(uTex,vUV).rgb*0.227027;
  c+=texture(uTex,vUV+uDir*1.384615).rgb*0.316216;
  c+=texture(uTex,vUV-uDir*1.384615).rgb*0.316216;
  c+=texture(uTex,vUV+uDir*3.230769).rgb*0.070270;
  c+=texture(uTex,vUV-uDir*3.230769).rgb*0.070270;
  fragColor=vec4(c,1.0);
}`;

  // Feature 11 (bloom) + Feature 12 (ACES filmic tone mapping, grading, lens effects).
  const COMPOSITE_FS = `#version 300 es
precision highp float;
${NOISE}
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uScene, uBloom, uFog;
uniform float uExposure, uBloomStrength, uTime, uUseBloom, uUseACES, uStorm;
uniform vec2 uSunScreen;
vec3 acesFilmic(vec3 x){
  const float a=2.51,b=0.03,c=2.43,d=0.59,e=0.14;
  return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.0,1.0);
}
void main(){
  vec2 dc=vUV-0.5;
  float r2=dot(dc,dc);
  // Subtle chromatic aberration towards the lens edges.
  vec2 ca=dc*r2*0.006;
  vec4 fg=texture(uFog,vUV);
  vec3 col=vec3(
    texture(uScene,vUV+ca).r,
    texture(uScene,vUV).g,
    texture(uScene,vUV-ca).b)*fg.a+fg.rgb;
  vec3 bloom=texture(uBloom,vUV).rgb;
  if(uUseBloom>0.5){
    col+=bloom*uBloomStrength;
    // Anamorphic sun streak through the bloom buffer.
    float streak=texture(uBloom,vec2(mix(vUV.x,uSunScreen.x,0.35),uSunScreen.y)).r;
    col+=vec3(1.0,0.62,0.30)*streak*0.22;
  }
  col*=uExposure;
  if(uUseACES>0.5) col=acesFilmic(col);
  else col=clamp(col,0.0,1.0);
  // Wasteland split-tone: cooler shadows, warm sandy highlights, gentle S-curve.
  float l=dot(col,vec3(0.2126,0.7152,0.0722));
  col*=mix(vec3(0.84,0.92,1.09),vec3(1.09,1.0,0.88),smoothstep(0.15,0.82,l));
  col=mix(col,col*col*(3.0-2.0*col),0.22);
  col=pow(col,vec3(1.0/2.2));
  col*=1.0-r2*0.72;
  float grain=(vnoise(gl_FragCoord.xy*0.7+uTime*19.0))*0.006;
  fragColor=vec4(clamp(col+grain,0.0,1.0),1.0);
}`;

  // Soft billboard dust / spray / smoke / ember particles.
  // Camera-distance fade prevents dust from ever obscuring the chase camera.
  const PARTICLE_VS = `#version 300 es
layout(location=0) in vec3 aCenter;
layout(location=1) in vec2 aCorner;
layout(location=2) in vec4 aColor;
layout(location=3) in float aSize;
uniform mat4 uView, uProj;
uniform vec3 uCamPos;
out vec2 vCorner;
out vec4 vColor;
out float vCamDist;
void main(){
  vec4 vp=uView*vec4(aCenter,1.0);
  vp.xy+=aCorner*aSize;
  gl_Position=uProj*vp;
  vCorner=aCorner;
  vColor=aColor;
  vCamDist=length(uCamPos-aCenter);
}`;

  const PARTICLE_FS = `#version 300 es
precision highp float;
${NOISE}
in vec2 vCorner;
in vec4 vColor;
in float vCamDist;
out vec4 fragColor;
uniform float uTime;
void main(){
  float r=length(vCorner);
  if(r>1.0) discard;
  float soft=pow(1.0-r,1.8);
  float n=0.72+0.45*fbm2(vCorner*3.0+uTime*0.3);
  float camFade=smoothstep(4.5,13.0,vCamDist);
  fragColor=vec4(vColor.rgb,vColor.a*soft*n*camFade);
}`;

  // Turbulent HDR flame: subdivided crossed ribbons billow in 3D in the vertex
  // shader; fragment shader models advected eddies, torn tongues, a colour ramp
  // driven by uCool/uHot (blue/royal-blue nitro, orange oil fires) and dark soot.
  const FLAME_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
uniform mat4 uModel, uViewProj;
uniform float uTime, uSeed, uAxis;
out vec2 vUV;
void main(){
  vUV=aUV;
  float t=aUV.y, sway=t*t;
  float sx=(sin(uTime*18.0-t*10.5+uSeed*2.7)*0.17
           +sin(uTime*29.0-t*17.0+uSeed*5.3)*0.065)*sway;
  float sy=(sin(uTime*14.5-t*8.2+uSeed*3.9)*0.14
           +cos(uTime*24.0-t*15.0+uSeed)*0.05)*sway;
  vec3 p=aPos;
  p.x+=sx;
  if(uAxis<0.5) p.y+=sy; else p.z+=sy;
  p.xz*=1.0+sin(uTime*22.0-t*13.0+uSeed)*0.07*t;
  gl_Position=uViewProj*uModel*vec4(p,1.0);
}`;

  const FLAME_FS = `#version 300 es
precision highp float;
${NOISE}
in vec2 vUV;
out vec4 fragColor;
uniform float uTime, uBoost, uSeed;
uniform vec3 uHot, uCool;
void main(){
  float t=vUV.y;
  float x=abs(vUV.x-0.5)*2.0;
  vec2 q=vec2(vUV.x*3.2+uSeed*1.7, t*3.2-uTime*6.8);
  float n1=fbm2(q);
  float n2=fbm2(q*2.2+vec2(-uTime*1.7,uTime*2.0));
  float turb=0.5+0.5*(n1*0.7+n2*0.3);
  // Narrow nozzle, bulging turbulent plume, torn and frayed tip.
  float env=(0.18+0.46*sin(min(t,0.95)*3.14159))*(1.0-smoothstep(0.35,1.0,t));
  env*=0.55+0.75*turb;
  float jag = (fbm2(q*3.8+vec2(uTime*2.4,-uTime*5.2))-0.5)*0.55*t;
  float edge=smoothstep(env,env*0.08,x+jag+(turb-0.5)*0.55*t);
  float tip=1.0-smoothstep(0.42,0.98,t+(turb-0.5)*0.62);
  // Break into differentiated tongues/fragments instead of a solid cylinder.
  float tongues = smoothstep(0.18,0.62, fbm2(vec2(vUV.x*7.0+uSeed*3.1, t*5.5-uTime*10.5)));
  float gaps = smoothstep(0.52,0.18, fbm2(vec2(vUV.x*2.6-uSeed, t*2.8-uTime*6.0)+t*0.35));
  float alpha=edge*tip*mix(0.35,1.0,tongues)*mix(0.55,1.0,gaps)*uBoost;
  if(alpha<0.012) discard;
  // Palette from uCool/uHot: royal-blue outer plume -> bright blue hot core.
  float heat=clamp((1.0-t*1.0)*(1.0-x*0.85)+turb*0.45,0.0,1.0);
  vec3 deep=uCool*0.28;
  vec3 body=uCool;
  vec3 core=uHot;
  vec3 col=mix(deep,body,smoothstep(0.02,0.34,heat));
  col=mix(col,core,smoothstep(0.32,0.74,heat));
  col=mix(col,core*1.35,smoothstep(0.74,0.99,heat));
  float flick=0.86+0.14*sin(t*16.0-uTime*26.0+uSeed)+0.06*sin(t*33.0+uTime*19.0);
  float soot=smoothstep(0.55,0.98,t)*(1.0-heat);
  col=mix(col,uCool*0.04,soot*0.92);
  float intensity=(0.85+heat*2.8)*flick;
  fragColor=vec4(col*intensity,clamp(alpha,0.0,1.0));
}`;

  MM.Shaders = {
    FULLSCREEN_VS, SHADOW_VS, SHADOW_FS, PBR_VS, PBR_FS,
    SKY_FS, WATER_VS, WATER_FS, FOG_FS, BRIGHT_FS, BLUR_FS, COMPOSITE_FS,
    PARTICLE_VS, PARTICLE_FS, FLAME_VS, FLAME_FS,
  };
})(window.MM = window.MM || {});

