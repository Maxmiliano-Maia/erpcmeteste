/**
 * @file auth.js
 * @description Módulo de autenticação do sistema SISGESTCME
 * Gerencia login, logout, recuperação de senha e verificação de usuários ativos
 */

import { auth, db } from "./firebase.js";
import {
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

/**
 * Verifica se um usuário está ativo no sistema
 * @async
 * @param {Object} user - Objeto do usuário Firebase
 * @param {string} user.uid - ID único do usuário
 * @returns {Promise<boolean>} true se ativo, false se desativado
 * @example
 * const isActive = await verificarUsuarioAtivo(firebaseUser);
 */
export const verificarUsuarioAtivo = async (user) => {
  try {
    const snap = await get(ref(db, `usuarios/${user.uid}`));
    const dados = snap.val();

    if (dados && dados.ativo === false) {
      await signOut(auth);
      alert("⚠️ Seu acesso foi desativado! Contate o administrador.");
      return false;
    }
    return true;
  } catch (error) {
    console.error("Erro ao verificar status do usuário:", error);
    return true;
  }
};

/**
 * Realiza login do usuário com email e senha
 * @async
 * @param {string} email - Email do usuário
 * @param {string} password - Senha do usuário
 * @returns {Promise<Object>} Credenciais do usuário autenticado
 * @throws {Error} Erro com mensagem amigável sobre o motivo da falha
 * @example
 * try {
 *   const credentials = await login("user@hospital.com", "senha123");
 * } catch (error) {
 *   console.error(error.message);
 * }
 */
export const login = async (email, password) => {
  try {
    if (!email || !password) {
      throw new Error("Email e senha são obrigatórios");
    }

    console.log("Tentando login para:", email);
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    console.log("Login bem-sucedido:", userCredential.user.email);

    const isActive = await verificarUsuarioAtivo(userCredential.user);
    if (!isActive) {
      throw new Error("Usuário desativado");
    }

    return userCredential;
  } catch (error) {
    console.error("Erro detalhado no login:", error);

    let mensagem = "";
    switch (error.code) {
      case "auth/invalid-email":
        mensagem = "❌ Email inválido. Verifique o formato do email.";
        break;
      case "auth/user-disabled":
        mensagem = "❌ Esta conta foi desativada. Contate o administrador.";
        break;
      case "auth/user-not-found":
        mensagem = "❌ Usuário não encontrado. Verifique o email ou cadastre-se.";
        break;
      case "auth/wrong-password":
        mensagem = "❌ Senha incorreta. Tente novamente.";
        break;
      case "auth/invalid-credential":
        mensagem = "❌ Email ou senha incorretos. Verifique suas credenciais.";
        break;
      case "auth/too-many-requests":
        mensagem = "❌ Muitas tentativas. Tente novamente mais tarde.";
        break;
      case "auth/network-request-failed":
        mensagem = "❌ Erro de rede. Verifique sua conexão com a internet.";
        break;
      default:
        mensagem = `❌ Erro ao fazer login: ${error.message}`;
    }

    throw new Error(mensagem);
  }
};

/**
 * Envia email de recuperação de senha para o usuário
 * @async
 * @param {string} email - Email do usuário
 * @returns {Promise<boolean>} true se enviado com sucesso
 * @example
 * const enviado = await recuperarSenha("user@hospital.com");
 */
export const recuperarSenha = async (email) => {
  try {
    if (!email) {
      throw new Error("Email é obrigatório");
    }

    await sendPasswordResetEmail(auth, email);
    alert(
      `✅ Email de recuperação enviado para ${email}\n\nVerifique sua caixa de entrada ou spam.`
    );
    return true;
  } catch (error) {
    console.error("Erro detalhado ao recuperar senha:", error);

    let mensagem = "";
    switch (error.code) {
      case "auth/invalid-email":
        mensagem = "❌ Email inválido. Verifique o formato do email.";
        break;
      case "auth/user-not-found":
        mensagem = "❌ Usuário não encontrado. Verifique o email digitado.";
        break;
      case "auth/too-many-requests":
        mensagem = "❌ Muitas tentativas. Tente novamente mais tarde.";
        break;
      default:
        mensagem = `❌ Erro ao enviar email: ${error.message}`;
    }

    alert(mensagem);
    return false;
  }
};

/**
 * Realiza logout do usuário atual
 * @async
 * @returns {Promise<boolean>} true se logout bem-sucedido
 * @throws {Error} Erro ao fazer logout
 * @example
 * await logout();
 */
export const logout = async () => {
  try {
    await signOut(auth);
    console.log("Logout realizado com sucesso");
    return true;
  } catch (error) {
    console.error("Erro ao fazer logout:", error);
    throw error;
  }
};
