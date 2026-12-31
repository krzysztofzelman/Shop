export interface ApiErrorInfo {
  status: number;
  message: string;
  retryAfterSeconds: number | null;
}
