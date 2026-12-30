// Auth service outages and rate limits must not erase a saved sign-in.
// Only definitive invalid-token responses should require authentication again.
export function authFailureStatus(error:unknown):401|503 {
  if(!error||typeof error!=="object")return 503;
  const {status,code}=error as {status?:number;code?:string};
  if(code==="bad_jwt"||code==="session_not_found"||code==="session_expired"||
    code==="refresh_token_not_found"||code==="refresh_token_already_used"||
    code==="user_not_found"||code==="user_banned")return 401;
  return status===401||status===403?401:503;
}
