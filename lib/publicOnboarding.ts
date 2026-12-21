/** Public acquisition links never imply that joining the waitlist creates an account. */
export function publicOnboardingDestination(paused:boolean){
 return paused?{href:"/early-access",label:"Join Early Access"}:{href:"/signup",label:"Create an account"};
}
