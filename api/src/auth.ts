import type { Request, Response, NextFunction } from 'express';

export function requireAppToken(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.APP_TOKEN;
  if (!expected) {
    return res.status(500).json({ error: 'Server misconfigured: APP_TOKEN missing' });
  }
  const token = req.header('x-app-token');
  if (!token || token !== expected) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return next();
}

