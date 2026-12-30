import assert from 'node:assert/strict';
import test from 'node:test';
process.env.NODE_ENV='test';process.env.MAILJET_API_KEY='fixture-key';process.env.MAILJET_SECRET_KEY='fixture-secret';process.env.EMAIL_FROM='sender@example.test';
test('support mail uses fixed owner inbox, verified reply address and plain text; provider failures do not claim acceptance',async()=>{
 const {deliverSupportMessage,SUPPORT_INBOX}=await import('../src/services/supportDelivery.js');
 const message={id:'00000000-0000-4000-8000-000000000001',topic:'Bug Report',message:'<script>fixture</script>',verifiedEmail:'verified@example.test'};
 let body:Record<string,any>|null=null;
 await deliverSupportMessage(message,async(url,options)=>{assert.equal(url,'https://api.mailjet.com/v3.1/send');body=JSON.parse(String(options?.body));return new Response(JSON.stringify({Messages:[{Status:'success'}]}),{status:200});});
 assert.equal(body!.Messages[0].To[0].Email,SUPPORT_INBOX);assert.equal(body!.Messages[0].ReplyTo.Email,message.verifiedEmail);assert.equal(body!.Messages[0].HTMLPart,undefined);assert.ok(body!.Messages[0].TextPart.includes(message.message));
 await assert.rejects(deliverSupportMessage(message,async()=>new Response('{}',{status:503})),/not accepted/);
 await assert.rejects(deliverSupportMessage(message,async()=>new Response(JSON.stringify({Messages:[{Status:'error'}]}),{status:200})),/not accepted/);
});
