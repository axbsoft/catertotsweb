// A throwable error that carries an HTTP status, so handlers can return proper
// 4xx codes for user/permission errors instead of a blanket 500.
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
