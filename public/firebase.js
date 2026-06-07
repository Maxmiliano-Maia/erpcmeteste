/**
 * @file firebase.js
 * @description Inicialização e configuração do Firebase para a aplicação SISGESTCME
 * Centraliza a configuração de autenticação, banco de dados em tempo real e armazenamento
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-storage.js";

/**
 * Configuração do Firebase
 * Contém credenciais para conexão com projeto Firebase
 * @type {Object}
 */
const firebaseConfig = {
  apiKey: "AIzaSyBdTLWybH4KfRtfUJpGP9PIBgvg84xDBhE",
  authDomain: "erpcmeteste.firebaseapp.com",
  databaseURL: "https://erpcmeteste-default-rtdb.firebaseio.com",
  projectId: "erpcmeteste",
  storageBucket: "erpcmeteste.firebasestorage.app",
  messagingSenderId: "245226284844",
  appId: "1:245226284844:web:922f6448c1952965652e89",
  measurementId: "G-0RQD8S5QK2"
};

/**
 * Inicializa aplicação Firebase
 */
const app = initializeApp(firebaseConfig);

/**
 * Instância de autenticação Firebase
 * Gerencia login, logout e autenticação de usuários
 * @type {Object}
 */
const auth = getAuth(app);

/**
 * Instância do banco de dados em tempo real Firebase
 * Armazena dados de materiais, usuários, histórico e esterilização
 * @type {Object}
 */
const db = getDatabase(app);

/**
 * Instância do armazenamento Firebase
 * Gerencia uploads de documentos e arquivos
 * @type {Object}
 */
const storage = getStorage(app);

export { auth, db, storage };
