import net from 'node:net';
import tls from 'node:tls';

const clean = value => String(value || '').trim();
const config = () => ({
  host: clean(process.env.SMTP_HOST),
  port: Number(process.env.SMTP_PORT || 587),
  user: clean(process.env.SMTP_USER),
  pass: clean(process.env.SMTP_PASS),
  from: clean(process.env.SMTP_FROM || process.env.SMTP_USER),
  secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true',
  appUrl: clean(process.env.APP_URL || process.env.FRONTEND_URL || 'http://localhost:5173')
});

function smtpSession(c, message) {
  return new Promise((resolve, reject) => {
    let socket, buffer='', queue=[], timer;
    const fail=e=>{clearTimeout(timer);try{socket?.destroy()}catch{};reject(e instanceof Error?e:new Error(String(e)))};
    const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>fail(new Error('SMTP connection timed out')),15000)};
    const wait=(codes)=>new Promise((res,rej)=>{queue.push({codes:new Set(codes),res,rej});arm()});
    const parse=chunk=>{buffer+=chunk.toString();let lines=buffer.split(/\r?\n/);buffer=lines.pop();for(const line of lines){if(!/^\d{3}[ -]/.test(line))continue;if(line[3]==='-')continue;const q=queue.shift();if(!q)continue;clearTimeout(timer);const code=Number(line.slice(0,3));q.codes.has(code)?q.res(line):q.rej(new Error(`SMTP ${line}`));}};
    const write=s=>socket.write(s+'\r\n');
    const start = async s => {socket=s;socket.setEncoding('utf8');socket.on('data',parse);socket.on('error',fail);try{
      await wait([220]); write('EHLO canteen-app'); await wait([250]);
      if(!c.secure){write('STARTTLS');await wait([220]);const old=socket;old.removeAllListeners('data');old.removeAllListeners('error');socket=tls.connect({socket:old,servername:c.host},()=>{});socket.setEncoding('utf8');socket.on('data',parse);socket.on('error',fail);write('EHLO canteen-app');await wait([250]);}
      write('AUTH LOGIN');await wait([334]);write(Buffer.from(c.user).toString('base64'));await wait([334]);write(Buffer.from(c.pass).toString('base64'));await wait([235]);
      write(`MAIL FROM:<${c.from}>`);await wait([250]);write(`RCPT TO:<${message.to}>`);await wait([250,251]);write('DATA');await wait([354]);
      socket.write(message.raw.replace(/^\./gm,'..')+'\r\n.\r\n');await wait([250]);write('QUIT');resolve();
    }catch(e){fail(e)}};
    if(c.secure) start(tls.connect({host:c.host,port:c.port,servername:c.host})); else start(net.connect({host:c.host,port:c.port}));
  });
}

export function emailConfigured(){const c=config();return Boolean(c.host&&c.port&&c.user&&c.pass&&c.from)}
export async function sendManagerOnboarding({name,email,password,canteenName}){
  const c=config(); if(!emailConfigured()) throw new Error('Onboarding email is not configured on the server');
  const subject='Your Canteen Manager account';
  const text=[`Hello ${name},`,'',`Your Canteen Manager account has been created${canteenName?` for ${canteenName}`:''}.`,`Login: ${email}`,`Temporary password: ${password}`,`Application: ${c.appUrl}`,'','You must change this temporary password after your first successful login before using the application.'].join('\n');
  const raw=[`From: ${c.from}`,`To: ${email}`,`Subject: ${subject}`,'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','',text].join('\r\n');
  await smtpSession(c,{to:email,raw});
}

export async function sendPasswordResetEmail({name,email,token}){
  const c=config(); if(!emailConfigured()) throw new Error('Password reset email is not configured on the server');
  const resetUrl=`${c.appUrl.replace(/\/$/,'')}/reset-password?token=${encodeURIComponent(token)}`;
  const subject='Reset your Canteen Management password';
  const text=[`Hello ${name || 'there'},`,'','A password reset was requested for your Canteen Management account.',`Reset password: ${resetUrl}`,'','This link expires in 30 minutes and can be used only once. If you did not request this, you can ignore this email.'].join('\n');
  const raw=[`From: ${c.from}`,`To: ${email}`,`Subject: ${subject}`,'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','',text].join('\r\n');
  await smtpSession(c,{to:email,raw});
}
