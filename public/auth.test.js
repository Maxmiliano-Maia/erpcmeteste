/**
 * @file auth.test.js
 * Testes unitários para o módulo de autenticação
 */

import { login, logout, recuperarSenha, verificarUsuarioAtivo } from "../auth.js";
import * as authModule from "firebase/auth";
import * as dbModule from "firebase/database";

// Mock dos módulos Firebase
jest.mock("firebase/auth");
jest.mock("firebase/database");
jest.mock("../firebase.js", () => ({
  auth: {},
  db: {}
}));

describe("auth.js - Autenticação", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("login()", () => {
    it("deve fazer login com credenciais válidas", async () => {
      const mockUser = {
        uid: "user123",
        email: "operador@hospital.com"
      };

      authModule.signInWithEmailAndPassword.mockResolvedValue({
        user: mockUser
      });

      dbModule.get.mockResolvedValue({
        val: () => ({ ativo: true })
      });

      const result = await login("operador@hospital.com", "senha123");

      expect(result).toBeDefined();
      expect(result.user.email).toBe("operador@hospital.com");
    });

    it("deve lançar erro quando email ou senha vazios", async () => {
      await expect(login("", "senha123")).rejects.toThrow("Email e senha são obrigatórios");
      await expect(login("email@test.com", "")).rejects.toThrow(
        "Email e senha são obrigatórios"
      );
    });

    it("deve lançar erro para email inválido", async () => {
      authModule.signInWithEmailAndPassword.mockRejectedValue({
        code: "auth/invalid-email",
        message: "Invalid email"
      });

      await expect(login("invalid-email", "senha123")).rejects.toThrow(
        "Email inválido"
      );
    });

    it("deve lançar erro para credenciais incorretas", async () => {
      authModule.signInWithEmailAndPassword.mockRejectedValue({
        code: "auth/invalid-credential",
        message: "Invalid credentials"
      });

      await expect(login("user@test.com", "wrongpass")).rejects.toThrow(
        "Email ou senha incorretos"
      );
    });

    it("deve bloquear login de usuário desativado", async () => {
      authModule.signInWithEmailAndPassword.mockResolvedValue({
        user: { uid: "user123", email: "user@test.com" }
      });

      dbModule.get.mockResolvedValue({
        val: () => ({ ativo: false })
      });

      authModule.signOut.mockResolvedValue(true);

      await expect(login("user@test.com", "senha123")).rejects.toThrow(
        "Usuário desativado"
      );
    });
  });

  describe("logout()", () => {
    it("deve fazer logout com sucesso", async () => {
      authModule.signOut.mockResolvedValue(true);

      const result = await logout();

      expect(result).toBe(true);
      expect(authModule.signOut).toHaveBeenCalled();
    });

    it("deve lançar erro ao falhar logout", async () => {
      authModule.signOut.mockRejectedValue(new Error("Logout failed"));

      await expect(logout()).rejects.toThrow("Logout failed");
    });
  });

  describe("recuperarSenha()", () => {
    it("deve enviar email de recuperação para email válido", async () => {
      authModule.sendPasswordResetEmail.mockResolvedValue(true);
      global.alert = jest.fn();

      const result = await recuperarSenha("user@hospital.com");

      expect(result).toBe(true);
      expect(authModule.sendPasswordResetEmail).toHaveBeenCalled();
    });

    it("deve lançar erro para email vazio", async () => {
      await expect(recuperarSenha("")).rejects.toThrow("Email é obrigatório");
    });
  });

  describe("verificarUsuarioAtivo()", () => {
    it("deve retornar true para usuário ativo", async () => {
      const mockUser = { uid: "user123" };

      dbModule.get.mockResolvedValue({
        val: () => ({ ativo: true })
      });

      const result = await verificarUsuarioAtivo(mockUser);

      expect(result).toBe(true);
    });

    it("deve retornar false para usuário desativado", async () => {
      const mockUser = { uid: "user123" };

      dbModule.get.mockResolvedValue({
        val: () => ({ ativo: false })
      });

      authModule.signOut.mockResolvedValue(true);
      global.alert = jest.fn();

      const result = await verificarUsuarioAtivo(mockUser);

      expect(result).toBe(false);
      expect(authModule.signOut).toHaveBeenCalled();
    });
  });
});