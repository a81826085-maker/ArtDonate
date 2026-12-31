const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
const json = (data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(request.method==="OPTIONS")return new Response(null,{headers:cors});
  if(url.pathname==="/api/create-invoice"&&request.method==="POST"){
   let body;try{body=await request.json()}catch{return json({error:"Некорректный запрос"},400)}
   const amount=Number(body.amount),nickname=String(body.nickname||"Аноним").slice(0,32),message=String(body.message||"").slice(0,180);
   if(!Number.isInteger(amount)||amount<1||amount>100000)return json({error:"Некорректная сумма"},400);
   if(!env.TELEGRAM_BOT_TOKEN||!env.ALERTS)return json({error:"Сервер ещё не настроен"},503);
   const payload=crypto.randomUUID();
   await env.ALERTS.put("pending:"+payload,JSON.stringify({amount,nickname,message,created:Date.now()}),{expirationTtl:3600});
   const resp=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/createInvoiceLink",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:"Донат на стрим",description:message||"Поддержка стрима",payload,provider_token:"",currency:"XTR",prices:[{label:"Поддержка стрима",amount}]})});
   const data=await resp.json();if(!data.ok){await env.ALERTS.delete("pending:"+payload);return json({error:"Telegram не смог создать счёт"},502)}
   return json({url:data.result});
  }
  if(url.pathname==="/telegram/webhook"&&request.method==="POST"){
   const update=await request.json();
   if(update.pre_checkout_query){const q=update.pre_checkout_query;await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/answerPreCheckoutQuery",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pre_checkout_query_id:q.id,ok:true})});}
   const payment=update.message?.successful_payment;
   if(payment){const key="pending:"+payment.invoice_payload;const raw=await env.ALERTS.get(key);if(raw){const donor=JSON.parse(raw);await env.ALERTS.delete(key);const event={id:payment.telegram_payment_charge_id,amount:payment.total_amount,nickname:donor.nickname,message:donor.message,created:Date.now()};await env.ALERTS.put("alert:"+event.created+":"+event.id,JSON.stringify(event),{expirationTtl:86400});await env.ALERTS.put("latest",JSON.stringify(event),{expirationTtl:86400});}}
   return json({ok:true});
  }
  if(url.pathname==="/api/latest-alert"){const raw=await env.ALERTS.get("latest");return json(raw?JSON.parse(raw):null)}
  if(url.pathname==="/health")return json({ok:true,service:"ArtDonate API"});
  return json({error:"Not found"},404);
 }
};