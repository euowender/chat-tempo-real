export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}
export const badRequest = (code: string, msg: string) => new AppError(400, code, msg);
export const unauthorized = (msg = "Não autorizado") => new AppError(401, "unauthorized", msg);
export const forbidden = (msg = "Acesso negado") => new AppError(403, "forbidden", msg);
export const notFound = (msg = "Não encontrado") => new AppError(404, "not_found", msg);
export const conflict = (code: string, msg: string) => new AppError(409, code, msg);
