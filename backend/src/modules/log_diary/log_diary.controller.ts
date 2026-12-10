import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../types/auth.types';
import { LogDiaryService } from './log_diary.service';

function handleError(res: Response, next: NextFunction, error: any) {
  if (error?.statusCode) {
    res.status(error.statusCode).json({
      success: false,
      error: error.message,
    });
    return;
  }
  next(error);
}

export class LogDiaryController {
  static async list(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await LogDiaryService.listEntries(req.user!, req.query as Record<string, unknown>);
      res.status(200).json({ success: true, data });
    } catch (error) {
      handleError(res, next, error);
    }
  }

  static async summary(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await LogDiaryService.getDailySummary(req.user!, req.query as Record<string, unknown>);
      res.status(200).json({ success: true, data });
    } catch (error) {
      handleError(res, next, error);
    }
  }

  static async create(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const entry = await LogDiaryService.createEntry(req.user!, (req.body || {}) as Record<string, unknown>);
      res.status(201).json({ success: true, data: entry });
    } catch (error) {
      handleError(res, next, error);
    }
  }

  static async update(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const entry = await LogDiaryService.updateEntry(
        req.user!,
        req.params.id,
        (req.body || {}) as Record<string, unknown>
      );
      res.status(200).json({ success: true, data: entry });
    } catch (error) {
      handleError(res, next, error);
    }
  }

  static async remove(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await LogDiaryService.deleteEntry(req.user!, req.params.id);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      handleError(res, next, error);
    }
  }
}
