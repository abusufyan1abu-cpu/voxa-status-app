import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import {config,isEmailConfigured} from '../config/env.js';

// Fixed owner-approved inbox: clients cannot turn this endpoint into an email relay.
export const SUPPORT_INBOX='abusufyan1.abu@gmail.com';
export async function deliverSupportMessage(request:{id:string;topic:string;message:string;verifiedEmail:string},sendFetch:typeof fetch=fetch){
 if(!isEmailConfigured())throw Error('Support delivery is unavailable.');
 const subject='ZEQU Support · '+request.topic+' · '+request.id;
 const text=`Support request ${request.id}\nAccount email: ${request.verifiedEmail}\nTopic: ${request.topic}\n\n${request.message}`;
 if(config.mailjetApiKey){
  const response=await sendFetch('https://api.mailjet.com/v3.1/send',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(config.mailjetApiKey+':'+config.mailjetSecretKey).toString('base64'),'Content-Type':'application/json'},body:JSON.stringify({Messages:[{From:{Email:config.emailFrom,Name:'ZEQU'},To:[{Email:SUPPORT_INBOX}],ReplyTo:{Email:request.verifiedEmail},Subject:subject,TextPart:text,CustomID:crypto.createHash('sha256').update(request.id).digest('hex') }]}),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Support delivery was not accepted.');
  const result=await response.json() as {Messages?:{Status?:string}[]};if(result.Messages?.[0]?.Status!=='success')throw Error('Support delivery was not accepted.');
 }else if(config.brevoApiKey){
  const response=await sendFetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':config.brevoApiKey,'Content-Type':'application/json'},body:JSON.stringify({sender:{name:'ZEQU',email:config.emailFrom},to:[{email:SUPPORT_INBOX}],replyTo:{email:request.verifiedEmail},subject,textContent:text}),signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('Support delivery was not accepted.');
 }else{
  const transport=nodemailer.createTransport({host:config.smtp.host,port:config.smtp.port,secure:config.smtp.port===465,requireTLS:true,connectionTimeout:12000,socketTimeout:15000,auth:{user:config.smtp.user,pass:config.smtp.pass}});
  const result=await transport.sendMail({from:config.smtp.from,to:SUPPORT_INBOX,replyTo:request.verifiedEmail,subject,text});if(!result.accepted?.length)throw Error('Support delivery was not accepted.');
 }
}
