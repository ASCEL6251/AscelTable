import { defineMiddleware } from 'astro:middleware';
export const onRequest=defineMiddleware(async(context,next)=>{
  const response=await next();
  response.headers.set('X-Content-Type-Options','nosniff');
  response.headers.set('X-Frame-Options','DENY');
  if(!response.headers.has('Referrer-Policy'))response.headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  if(context.url.pathname.startsWith('/app')||context.url.pathname.startsWith('/api')||context.url.pathname.startsWith('/menu'))response.headers.set('X-Robots-Tag','noindex');
  return response;
});
