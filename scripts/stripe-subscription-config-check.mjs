import Stripe from "stripe";
const env=process.env;
const mode=env.STRIPE_SERVONAS_BILLING_MODE, key=env.STRIPE_SECRET_KEY, accountId=env.STRIPE_SERVONAS_BILLING_ACCOUNT_ID;
if(!["test","live"].includes(mode)||!key||!accountId||
 !key.startsWith(mode==="test"?"sk_test_":"sk_live_")||
 !env.STRIPE_SERVONAS_GROWTH_PRICE_ID||!env.STRIPE_SERVONAS_SCALE_PRICE_ID){
 console.error("Missing or inconsistent platform billing configuration. No Stripe requests made.");
 process.exit(1);
}
try{
 const stripe=new Stripe(key);
 const account=await stripe.accounts.retrieve();
 if(account.id!==accountId)throw Error("Platform account mismatch");
 for(const [plan,id,cents] of [["growth",env.STRIPE_SERVONAS_GROWTH_PRICE_ID,5000],["scale",env.STRIPE_SERVONAS_SCALE_PRICE_ID,15000]]){
  const price=await stripe.prices.retrieve(id,{expand:["product"]}),product=price.product;
  if(!price.active||price.livemode!==(mode==="live")||price.currency!=="usd"||price.unit_amount!==cents||
   price.recurring?.interval!=="month"||price.recurring.interval_count!==1||
   typeof product==="string"||"deleted" in product||!product.active||product.livemode!==price.livemode)
   throw Error(`${plan} price mismatch`);
  console.log(`${plan}: verified ${mode} USD monthly ${cents} cents`);
 }
}catch{
 console.error("Stripe account or price verification failed. Review configuration in the Stripe dashboard.");
 process.exitCode=1;
}
