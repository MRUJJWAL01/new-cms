import net from 'node:net';
import tls from 'node:tls';
import logs from '../config/logger.js';

const clean = value => String(value || '').trim();
const config = () => ({
  provider: clean(process.env.EMAIL_PROVIDER || (process.env.BREVO_API_KEY ? 'brevo' : 'smtp')).toLowerCase(),
  brevoApiKey: clean(process.env.BREVO_API_KEY),
  brevoSender: clean(process.env.BREVO_SENDER_EMAIL),
  senderName: clean(process.env.BREVO_SENDER_NAME || 'Krishna Facility'),
  host: clean(process.env.SMTP_HOST),
  port: Number(process.env.SMTP_PORT || 587),
  user: clean(process.env.SMTP_USER),
  pass: /^smtp\.gmail\.com$/i.test(clean(process.env.SMTP_HOST)) ? clean(process.env.SMTP_PASS).replace(/\s/g, '') : clean(process.env.SMTP_PASS),
  from: clean(process.env.SMTP_FROM || process.env.SMTP_USER),
  secure: clean(process.env.SMTP_SECURE).toLowerCase() === 'true' || (!clean(process.env.SMTP_SECURE) && Number(process.env.SMTP_PORT) === 465),
  appUrl: clean(process.env.APP_URL || process.env.FRONTEND_URL || 'https://krishnafacility.in')
});

function smtpSession(c, message) {
  return new Promise((resolve, reject) => {
    let socket, buffer='', queue=[], timer, settled=false;
    const fail=e=>{if(settled)return;settled=true;clearTimeout(timer);const error=e instanceof Error?e:new Error(String(e));for(const q of queue.splice(0))q.rej(error);socket?.destroy();reject(error)};
    const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>fail(new Error('SMTP connection timed out')),15000)};
    const wait=(codes)=>new Promise((res,rej)=>{queue.push({codes:new Set(codes),res,rej});arm()});
    const parse=chunk=>{buffer+=chunk.toString();let lines=buffer.split(/\r?\n/);buffer=lines.pop();for(const line of lines){if(!/^\d{3}[ -]/.test(line))continue;if(line[3]==='-')continue;const q=queue.shift();if(!q)continue;clearTimeout(timer);const code=Number(line.slice(0,3));q.codes.has(code)?q.res(line):q.rej(new Error(`SMTP ${line}`));}};
    const write=s=>socket.write(s+'\r\n');
    const closed=()=>fail(new Error('SMTP connection closed before the email was accepted'));
    const start = async s => {socket=s;socket.setEncoding('utf8');socket.on('data',parse);socket.on('error',fail);socket.on('close',closed);try{
      await wait([220]); write('EHLO canteen-app'); await wait([250]);
      if(!c.secure){write('STARTTLS');await wait([220]);const old=socket;old.removeListener('data',parse);old.removeListener('close',closed);socket=tls.connect({socket:old,servername:c.host});socket.setEncoding('utf8');socket.on('data',parse);socket.on('error',fail);socket.on('close',closed);await new Promise((res,rej)=>{arm();socket.once('secureConnect',()=>{clearTimeout(timer);res()});socket.once('error',rej);socket.once('close',()=>rej(new Error('SMTP TLS connection closed')))});write('EHLO canteen-app');await wait([250]);}
      write('AUTH LOGIN');await wait([334]);write(Buffer.from(c.user).toString('base64'));await wait([334]);write(Buffer.from(c.pass).toString('base64'));await wait([235]);
      write(`MAIL FROM:<${c.from}>`);await wait([250]);write(`RCPT TO:<${message.to}>`);await wait([250,251]);write('DATA');await wait([354]);
      socket.write(message.raw.replace(/^\./gm,'..')+'\r\n.\r\n');const receipt=await wait([250]);settled=true;clearTimeout(timer);socket.end('QUIT\r\n');resolve(receipt);
    }catch(e){fail(e)}};
    if(c.secure) start(tls.connect({host:c.host,port:c.port,servername:c.host})); else start(net.connect({host:c.host,port:c.port}));
  });
}

export function emailConfigured(){return configurationErrors(config()).length===0}
function configurationErrors(c){
  if(c.provider==='brevo')return [!c.brevoApiKey&&'BREVO_API_KEY',!c.brevoSender&&'BREVO_SENDER_EMAIL'].filter(Boolean);
  if(c.provider!=='smtp')return ['EMAIL_PROVIDER (brevo or smtp)'];
  const missing=['host','user','pass','from'].filter(key=>!c[key]).map(key=>`SMTP_${key.toUpperCase()}`);
  if(!Number.isInteger(c.port)||c.port<1||c.port>65535)missing.push('SMTP_PORT');
  return missing;
}
function requireEmailConfig(c){
  const missing=configurationErrors(c);
  if(missing.length){logs.error({missing},'Email configuration is incomplete');throw new Error(`Email configuration is missing or invalid: ${missing.join(', ')}`)}
  logs.info({provider:c.provider},'Email transport configured');
}
async function deliverEmail(c,{email,subject,html,text,raw}){
  if(c.provider==='smtp')return smtpSession(c,{to:email,raw});
  logs.info({provider:'brevo'},'Submitting transactional email');
  try{
    const response=await fetch('https://api.brevo.com/v3/smtp/email',{
      method:'POST',
      headers:{'api-key':c.brevoApiKey,'Content-Type':'application/json',Accept:'application/json'},
      body:JSON.stringify({sender:{email:c.brevoSender,name:c.senderName},to:[{email}],subject,...(html?{htmlContent:html}:{textContent:text})}),
      signal:AbortSignal.timeout(15000)
    });
    if(!response.ok){
      const hints={400:'Check the verified sender and email configuration.',401:'Check BREVO_API_KEY.',402:'Check your Brevo sending credits.',403:'Check your Brevo account activation, API permissions and allowed IPs.',429:'Brevo rate limit reached; check your sending limits.'};
      throw new Error(`Brevo email request failed (HTTP ${response.status}). ${hints[response.status]||'Check Brevo transactional logs.'}`);
    }
    const result=await response.json();
    if(!result.messageId)throw new Error('Brevo returned no message ID; delivery status is unknown. Check Brevo transactional logs before retrying.');
    return result.messageId;
  }catch(error){
    logs.error({provider:'brevo',errorType:error.name},'Brevo email submission failed');
    if(error.name==='TimeoutError'||error.name==='AbortError')throw new Error('Brevo request timed out; delivery status is unknown. Check Brevo transactional logs before retrying.');
    throw error;
  }
}
export async function sendManagerOnboarding({name,email,password,canteenName}){
  const c=config(); requireEmailConfig(c);
  const subject='Welcome aboard - Krishna Facility Canteen Manager';
  const esc=v=>String(v||'').replace(/[&<>\"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  const loginUrl=c.appUrl.replace(/\/$/,'')+'/login';
  logs.info({email,canteenName,loginUrl},'Sending manager onboarding email');
  const html=`<!doctype html><html><body style="margin:0;background:#f4f7fb;font-family:Arial,sans-serif;color:#17233b"><div style="max-width:620px;margin:32px auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e6eaf0"><div style="background:#17233b;color:#fff;padding:28px 32px"><div style="font-size:13px;letter-spacing:1.4px;text-transform:uppercase;opacity:.8">Krishna Facility</div><h1 style="margin:8px 0 0;font-size:26px">Welcome aboard</h1></div><div style="padding:30px 32px"><p>Hello <strong>${esc(name)}</strong>,</p><p>Your Canteen Manager account${canteenName?` for <strong>${esc(canteenName)}</strong>`:''} is ready.</p><div style="background:#f6f8fb;border-radius:10px;padding:18px 20px;margin:22px 0"><div style="margin-bottom:10px"><strong>Login:</strong><br>${esc(email)}</div><div><strong>Temporary password</strong><br><code style="font-size:15px">${esc(password)}</code></div></div><p>For security, you must change this temporary password immediately after your first sign-in.</p><p><strong>Application:</strong> ${esc(loginUrl)}</p><p style="margin:26px 0"><a href="${esc(loginUrl)}" style="background:#2f5ec4;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block">Sign in to Krishna Facility</a></p><p style="font-size:13px;color:#667085">If you were not expecting this account, please contact your Krishna Facility administrator.</p></div></div></body></html>`;
  const raw=[`From: ${c.from}`,`To: ${email}`,`Subject: ${subject}`,'MIME-Version: 1.0','Content-Type: text/html; charset=UTF-8','',html].join('\r\n');
  try{const receipt=await deliverEmail(c,{email,subject,html,raw});logs.info({email,provider:c.provider,receipt},'Email provider accepted manager onboarding email; inbox delivery is not confirmed')}catch(error){logs.error({email,code:error.code,message:error.message},'Manager onboarding email failed');throw error}
}

export async function sendPasswordResetEmail({name,email,token}){
  const c=config(); requireEmailConfig(c);
  const resetUrl=`${c.appUrl.replace(/\/$/,'')}/reset-password?token=${encodeURIComponent(token)}`;
  logs.info({email},'Sending password reset email');
  const subject='Reset your Canteen Management password';
  const text=[`Hello ${name || 'there'},`,'','A password reset was requested for your Canteen Management account.',`Reset password: ${resetUrl}`,'','This link expires in 30 minutes and can be used only once. If you did not request this, you can ignore this email.'].join('\n');
  const raw=[`From: ${c.from}`,`To: ${email}`,`Subject: ${subject}`,'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','',text].join('\r\n');
  try{const receipt=await deliverEmail(c,{email,subject,text,raw});logs.info({email,provider:c.provider,receipt},'Email provider accepted password reset email; inbox delivery is not confirmed')}catch(error){logs.error({email,code:error.code,message:error.message},'Password reset email failed');throw error}
}
