/**
 * @file crud.test.js
 * Testes unitários para o módulo de operações CRUD
 */

import { registrarHistorico } from "../crud.js";
import * as dbModule from "firebase/database";

jest.mock("firebase/database");
jest.mock("../firebase.js", () => ({
  auth: { currentUser: { email: "operador@hospital.com" } },
  db: {}
}));

describe("crud.js - Operações de Dados", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("registrarHistorico()", () => {
    it("deve registrar movimento de material com sucesso", async () => {
      const mockRef = jest.fn();
      dbModule.ref.mockReturnValue(mockRef);
      dbModule.push.mockReturnValue({ key: "evento001" });
      dbModule.set.mockResolvedValue(true);

      const consoleSpy = jest.spyOn(console, "log").mockImplementation();

      const result = await registrarHistorico("mat123", "conferencia", "lavagem");

      expect(result).toBe(true);
      expect(dbModule.set).toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("\u2705 [HISTÓRICO]")
      );

      consoleSpy.mockRestore();
    });

    it("deve retornar false quando ID não fornecido", async () => {
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();

      const result = await registrarHistorico(null, "conferencia", "lavagem");

      expect(result).toBe(false);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining("ID não fornecido")
      );

      consoleErrorSpy.mockRestore();
    });

    it("deve incluir timestamp no evento", async () => {
      const setMock = jest.fn().mockResolvedValue(true);
      dbModule.ref.mockReturnValue(jest.fn());
      dbModule.push.mockReturnValue({ key: "evento001" });
      dbModule.set.mockImplementation(setMock);

      jest.spyOn(console, "log").mockImplementation();

      await registrarHistorico("mat123", "conferencia", "lavagem");

      expect(setMock).toHaveBeenCalledWith(
        expect.any(Object),
        expect.objectContaining({
          de: "conferencia",
          para: "lavagem",
          timestamp: expect.any(Number)
        })
      );
    });

    it("deve retornar false em caso de erro no Firebase", async () => {
      dbModule.ref.mockReturnValue(jest.fn());
      dbModule.push.mockReturnValue({ key: "evento001" });
      dbModule.set.mockRejectedValue(new Error("Firebase error"));

      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();

      const result = await registrarHistorico("mat123", "conferencia", "lavagem");

      expect(result).toBe(false);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "\u274c Erro ao registrar histórico:",
        expect.any(Error)
      );

      consoleErrorSpy.mockRestore();
    });
  });
});