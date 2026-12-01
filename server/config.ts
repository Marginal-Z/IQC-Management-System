import {existsSync} from 'node:fs';
import {resolve} from 'node:path';

function port(value:string|undefined,fallback:number){const parsed=Number(value??fallback);if(!Number.isInteger(parsed)||parsed<1||parsed>65535)throw new Error('Invalid server port.');return parsed;}
export function runtimeConfig(env:NodeJS.ProcessEnv=process.env){
  const httpsEnabled=!!(env.TLS_CERT_FILE||env.TLS_KEY_FILE||env.HTTPS_PORT);
  if(httpsEnabled&&(!env.TLS_CERT_FILE||!env.TLS_KEY_FILE||!env.TLS_CA_FILE))throw new Error('HTTPS requires TLS_CERT_FILE, TLS_KEY_FILE and TLS_CA_FILE.');
  const config={host:env.HOST??'127.0.0.1',port:port(env.PORT,3001),httpsEnabled,httpsHost:env.HTTPS_HOST??'0.0.0.0',httpsPort:port(env.HTTPS_PORT,3443),certFile:resolve(env.TLS_CERT_FILE??'.secrets/tls/server-chain.crt'),keyFile:resolve(env.TLS_KEY_FILE??'.secrets/tls/server.key.pem'),caFile:resolve(env.TLS_CA_FILE??'config/iqc-root-ca.crt')};
  if(httpsEnabled&&!['127.0.0.1','::1','localhost'].includes(config.host))throw new Error('With HTTPS enabled, the HTTP listener must bind to loopback.');
  if(httpsEnabled&&config.port===config.httpsPort)throw new Error('HTTP and HTTPS ports must differ.');
  return config;
}
if(process.argv.includes('--print-runtime-config')){
  if(existsSync('.env'))process.loadEnvFile('.env');
  const config=runtimeConfig();
  console.log(JSON.stringify({localUrl:`http://127.0.0.1:${config.port}`,lanProtocol:config.httpsEnabled?'https':'http',lanPort:config.httpsEnabled?config.httpsPort:config.port,caFile:config.httpsEnabled?config.caFile:null}));
}
