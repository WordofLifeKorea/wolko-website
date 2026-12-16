/** 소스북 API 공통 응답 (데스크톱 프로그램이 부른다) */
export const CORS = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
export const json = (body, status = 200) => Response.json(body, { status, headers: CORS });
export const LOGIN = '월코 포탈 계정으로 로그인해 주세요.';
export const options = (methods) => () => new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': `${methods}, OPTIONS`, 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } });
