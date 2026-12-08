const required=["STRIPE_TEST_SECRET_KEY","STRIPE_TEST_CONNECTED_ACCOUNT_ID"];
const missing=required.filter(key=>!process.env[key]);
if(missing.length){console.error("Missing required GitHub secrets: "+missing.join(", "));process.exit(2);}
if(!process.env.STRIPE_TEST_SECRET_KEY.startsWith("sk_test_")){console.error("STRIPE_TEST_SECRET_KEY is not a Stripe test-mode secret.");process.exit(2);}
if(!/^acct_[A-Za-z0-9]+$/.test(process.env.STRIPE_TEST_CONNECTED_ACCOUNT_ID)){console.error("STRIPE_TEST_CONNECTED_ACCOUNT_ID is not a connected-account ID.");process.exit(2);}
console.log("Stripe test-mode configuration present: secret and connected account IDs are redacted.");
