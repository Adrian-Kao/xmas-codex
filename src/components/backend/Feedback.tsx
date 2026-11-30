import { normalizeError } from '../../services/api';
export function ErrorMessage({error}:{error:unknown}){return <p className="be-error" role="alert">{normalizeError(error).message}</p>;}
