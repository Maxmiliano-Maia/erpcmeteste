# 👨‍💻 CONTRIBUTING.md - SISGESTCME

## Bem-vindo ao Projeto!

Este documento descreve como contribuir para o SISGESTCME com qualidade e consistência.

---

## 🚀 Configuração Inicial

### 1. Clone o repositório
```bash
git clone https://github.com/Maxmiliano-Maia/sisgestcme.git
cd sisgestcme
```

### 2. Instale as dependências
```bash
npm install
```

### 3. Verifique que tudo funciona
```bash
npm run lint        # Verifica estilo de código
npm test            # Executa testes
npm run format      # Formata código
```

---

## 📝 Padrões de Código

### Naming Convention

```javascript
// ✅ CORRETO

// Funções: camelCase
export const adicionarMaterial = async (dados) => {};

// Variáveis: camelCase
const statusAtual = "lavagem";
const usuarioFinal = auth.currentUser?.email;

// Constantes: UPPER_SNAKE_CASE
const STATUS_VALIDOS = ["lavagem", "desinfeccao"];
const DEFAULT_TIMEOUT = 5000;
```

---

### Documentação com JSDoc

Toda função exportada deve ter JSDoc:

```javascript
/**
 * Descrição clara da função em uma linha
 * @async
 * @param {string} email - O que é o parâmetro
 * @returns {Promise<boolean>} O que retorna
 * @throws {Error} Quando e por quê lança erro
 * @example
 * const result = await minhaFuncao("user@example.com");
 */
export const minhaFuncao = async (email) => {
  // Implementação
};
```

---

## 🧪 Testes

### Executar Testes

```bash
# Todos os testes
npm test

# Watch mode
npm test -- --watch

# Com cobertura
npm test -- --coverage
```

**Mínimo esperado**:
- ✅ Teste do fluxo feliz (sucesso)
- ✅ Teste do fluxo de erro
- ✅ Validação de inputs

---

## 🎨 Formatação de Código

### ESLint (Verificação)

```bash
# Verifica erros
npm run lint

# Corrige automaticamente
npm run lint:fix
```

### Prettier (Formatação)

```bash
# Formata todos os arquivos
npm run format

# Verifica se estão formatados
npm run format:check
```

---

## 🔄 Fluxo de Contribuição

### 1. Crie uma Branch
```bash
git checkout -b feature/sua-feature
```

### 2. Faça Commits Claros
```bash
git commit -m "feat: adicionar função de busca avançada"
```

### 3. Rode os Checks Antes de Push
```bash
npm run lint:fix    # Corrige automaticamente
npm test            # Executa testes
```

### 4. Crie um Pull Request
- Descreva o que foi feito
- Referencie issues relacionadas

---

## 📚 Recursos Úteis

- [Firebase Docs](https://firebase.google.com/docs)
- [ESLint Rules](https://eslint.org/docs/rules/)
- [Jest Testing Guide](https://jestjs.io/)

---

*Última atualização: 15/05/2026*