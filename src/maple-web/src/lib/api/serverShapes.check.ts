// Compile-time checks (no runtime code; nothing imports this file) that the request bodies and small answers typed in
// the API client match the server's shapes in api.generated.ts, so a server change that breaks one fails `tsc`. The
// wire types in ../types.ts are checked there.
import type { components } from "../api.generated";
import type { Sent } from "../types";
import type { accountApi } from "./account";
import type { adminApi } from "./admin";
import type { authApi } from "./auth";
import type { NoteChanges } from "./notes";

type Schemas = components["schemas"];
type Assert<T extends true> = T;
/** The body the client sends has the server's shape, with no property the server would ignore. */
type Sends<Client, Server> = [Client] extends [Server] ? ([Exclude<keyof Client, keyof Server>] extends [never] ? true : false) : false;
/** Every answer the server can send is a valid value of the type the client reads it as. */
type Reads<Server, Client> = [Sent<Server>] extends [Client] ? true : false;
type Arg<F, N extends number> = F extends (...args: infer A) => unknown ? A[N] : never;

export type RequestBodiesMatchServer = Assert<
  [
    Sends<Arg<typeof authApi.login, 0>, Schemas["LoginRequest"]>,
    Sends<Arg<typeof authApi.register, 0>, Schemas["RegisterRequest"]>,
    Sends<Arg<typeof authApi.changePassword, 0>, Schemas["ChangePasswordRequest"]>,
    Sends<Arg<typeof accountApi.conversion.note, 1>, Schemas["ConvertNoteRequest"]>,
    Sends<Arg<typeof accountApi.e2ee.enable, 0>, Schemas["EnableEndToEndRequest"]>,
    Sends<Arg<typeof accountApi.e2ee.replaceRecoveryKey, 0>, Schemas["ReplaceRecoveryKeyRequest"]>,
    Sends<Arg<typeof accountApi.recovery.reset, 0>, Schemas["ResetWithRecoveryKeyRequest"]>,
    Sends<Arg<typeof adminApi.admin.updateUser, 1>, Schemas["UpdateUserRequest"]>,
    Sends<NoteChanges, Schemas["PatchNoteRequest"]>,
  ] extends true[]
    ? true
    : false
>;

export type InlineAnswersMatchServer = Assert<
  [
    Reads<Schemas["RecoveryKeyResponse"], { userId: string; recoveryWrappedKey: string }>,
    Reads<Schemas["PasskeySignInResponse"], { passkeyId: string; wrappedKey: string | null }>,
    Reads<Schemas["RecoveryCodesResponse"], { codes: string[] }>,
    Reads<Schemas["ImportExistingResponse"], { existing: string[] }>,
    Reads<Schemas["E2eeKeyResponse"], { wrappedKey: string }>,
    Reads<Schemas["SessionKeyResponse"], { key: string }>,
  ] extends true[]
    ? true
    : false
>;
