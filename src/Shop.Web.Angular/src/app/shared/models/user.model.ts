export interface User {
  id: number;
  login: string;
}

export interface RegisterUserRequest {
  login: string;
  password: string;
}
