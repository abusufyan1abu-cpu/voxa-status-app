import type {RequestHandler,Response} from 'express';
import type {AuthenticatedRequest} from './auth.js';
export const safeRoute=(handler:(req:AuthenticatedRequest,res:Response)=>Promise<unknown>):RequestHandler=>(req,res)=>{
  void handler(req as AuthenticatedRequest,res).catch((error)=>{
    if(process.env.NODE_ENV==='test')console.error('Test route failure:',error instanceof Error?error.message:'Unknown error');
    if(!res.headersSent)res.status(503).json({message:'Service temporarily unavailable. Please retry.'});
  });
};
