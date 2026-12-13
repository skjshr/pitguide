#include <cmath>
#include <algorithm>
#include <vector>
using namespace std;
struct vec{
float x,y,z;
vec operator-(vec b){return{x-b.x,y-b.y,z-b.z};}
vec operator+(vec b){return{x+b.x,y+b.y,z+b.z};}
vec operator*(float t){return{x*t,y*t,z*t};}
float dot(vec b){return x*b.x+y*b.y+z*b.z;}
vec cross(vec b){return {y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x};}
vec unit(){return *this*(1.f/sqrtf(dot(*this)+1e-20f));}
};
extern "C" void draw(int w,int h,int n,vec *v,unsigned char *out){
vector<float> z(w*h,-10000);
vector<vec> col(w*h);
for(int i=0;i<w*h;i++){float u=float(i/w)/h;col[i]={242-17*u,247-15*u,249-11*u};}
for(int i=0;i<n;i++,v+=4){
vec a=v[0],b=v[1],c=v[2],q=b-a,t=c-a,N=q.cross(t).unit();
if(N.z<0)N=N*(-1);
float den=q.x*t.y-q.y*t.x;if(fabs(den)<0.001)continue;
float K=0.62f+0.46f*max(0.f,N.dot({-.38f,-.71f,.59f}))+0.12f*max(0.f,N.dot({.87f,-.2f,.43f}));
float s=32*powf(max(0.f,N.dot({-.2f,-.43f,.88f})),36)+14*powf(1-N.z,3);
vec color=v[3]*K+vec{s,s,s};
int xl=max(0,(int)floor(min({a.x,b.x,c.x}))),xr=min(w-1,(int)ceil(max({a.x,b.x,c.x}))),yl=max(0,(int)floor(min({a.y,b.y,c.y}))),yr=min(h-1,(int)ceil(max({a.y,b.y,c.y})));
for(int y=yl;y<=yr;y++)for(int x=xl;x<=xr;x++){
 float dx=x-a.x,dy=y-a.y;float u=(dx*t.y-dy*t.x)/den, p=(dy*q.x-dx*q.y)/den;
 if(u<-.0001f||p<-.0001f||u+p>1.0001)continue;
 float d=a.z+q.z*u+t.z*p;int k=y*w+x;if(z[k]<d){z[k]=d;col[k]=color;}
}}
const int dx[8]={1,1,0,-1,-1,-1,0,1},dy[8]={0,1,1,1,0,-1,-1,-1};
for(int y=0;y<h;y++)for(int x=0;x<w;x++){
 int k=y*w+x;float ao=0;
 if(z[k]>-9900 && x>18&&x<w-18&&y>18&&y<h-18){
 for(int d=0;d<8;d++){int a=dx[d]+w*dy[d];float f=z[k+a]-z[k],g=z[k+6*a]-z[k],j=z[k+16*a]-z[k];if(f>5)ao+=.08;if(g>6&&g<130)ao+=.027;if(j>14&&j<150)ao+=.016;}
 }
 vec c=col[k]*max(.38f,1-ao);
 out[3*k]=min(c.x,255.f);out[3*k+1]=min(c.y,255.f);out[3*k+2]=min(c.z,255.f);
}}
