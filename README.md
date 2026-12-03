# MozScaff — Sistema de Gestão de Aluguer de Andaimes e Cofragem (protótipo)

Protótipo navegável para demonstração ao cliente, feito com base no documento
*Levantamento de Requisitos v1.0* (Nov 2026) e nas listas de alterações seguintes.
Feito em HTML, CSS e JavaScript, sem dependências nem servidor.

**Versão online:** https://machaieie.github.io/Aluguer_Andaimes/

## Como funciona (fluxo de uma ferragem)

**Balcão**
1. **Cotação**: não é preciso cadastro (basta o nome), ou parte-se de um cliente já registado.
   O período é em **semanas** (preço semanal) ou em **dias** (preço semanal ÷ 7).
   Cada artigo pode ter **desconto** em %. O **peso** das peças entra como custo de transporte
   (MT por kg). Ao total soma-se o **IVA de 16%**. A cotação pode ser **editada** até ao pagamento.
2. **Aprovação**: o interessado passa a cliente (com **ID**, ex.: `CL-0005`) e escolhe-se a obra.
3. **Proforma** para o cliente pagar, com a conta bancária da empresa.
4. **Pagamento**: a cotação passa a **fatura**, o material fica reservado e o cliente recebe
   um **talão com senha** (ex.: `MP-004`).

**Armazém**
5. O cliente aparece na **fila de levantamento** e é **chamado** pelo nome (ecrã de chamada).
6. **Entrega**: guia em duas vias, com a descrição de cada peça.
7. **Devolução**: peças devolvidas, danificadas e perdidas, com descrição. O sistema compara
   os dias em obra com os dias já pagos e emite a **fatura de acerto** (ou um crédito).

**Faturação mensal**
8. O período de faturação vai do **dia 26 de um mês ao dia 25 do seguinte**. No fim de cada
   período, cada obra que continua com material recebe uma fatura pelos dias ainda não pagos.
   Com o **processamento automático** ligado, isto é feito sozinho quando o sistema é aberto
   a partir do dia 26.

## Utilizadores de demonstração

| Perfil        | Utilizador  | Palavra-passe | Pode |
|---------------|-------------|---------------|------|
| Administrador | `admin`     | `admin123`    | Tudo, incluindo preços, armazéns e utilizadores |
| Balcão        | `balcao`    | `balcao123`   | Cotações, descontos, clientes, pagamentos, faturas, relatórios |
| Apontador     | `apontador` | `apont123`    | Fila, chamada, entregas, devoluções, clientes |

Todos os utilizadores podem registar e editar clientes. Só o administrador altera preços.
No primeiro login de cada utilizador abre um tutorial. Para o rever, use o botão **Tutorial**.

## Armazém

O sistema está configurado com um armazém, **Maputo**, por isso não aparece a escolha de
armazém. O nome muda-se em **Configurações**. Se for criado outro armazém, a escolha de
armazém volta a aparecer nas cotações, no stock e nos relatórios.

## O que o protótipo cobre

- Artigos por categoria e medida, com preço por semana, peso e stock (RF01–RF04)
- Cotações sem cadastro ou ligadas a cliente, editáveis, com desconto, peso e IVA (RF05–RF06)
- Clientes particulares e empresas, com ID, histórico de nomes e várias obras (RF07–RF09)
- Guias de entrega e devolução em duas vias, com descrição das peças; lista de guias por datas para imprimir (RF10–RF14)
- Mapa de movimentos e inventário de cada obra, com "pago até" (RF15–RF18)
- Faturação por obra com IVA 16%, conta bancária na fatura, pagamento das faturas (RF19–RF25)
- Danos e perdas na devolução (RF26–RF27)
- Relatórios por período de faturação 26–25, cliente e obra (RF28–RF29)
- Faturação mensal automática dos clientes com material

Os dados ficam guardados no navegador (`localStorage`). Para voltar aos dados
iniciais: **Configurações → Repor dados de exemplo**.

## Abrir no computador

Abra o `index.html` no navegador, com duplo clique. Não precisa de instalar nada.

## Testes

Os testes verificam as regras de negócio: preços semanais e diários, desconto, peso, IVA,
edição da cotação, pagamento, acerto na devolução, período 26–25, processamento automático,
ID e histórico do cliente, e as permissões de cada perfil.

```bash
npm test
```

É preciso o Node.js 18 ou mais recente. Não há pacotes para instalar.

## Publicação automática (GitHub Actions)

O ficheiro `.github/workflows/deploy.yml` faz o seguinte:

1. Em cada **push** ou **pull request**: verifica a sintaxe do `app.js` e corre os testes.
2. Em cada **push para o ramo `main`**, se os testes passarem: publica o site no GitHub Pages.

Se algum teste falhar, o site não é actualizado.

## Estrutura

```
index.html                    Estrutura da página e ecrã de login
styles.css                    Aspecto visual (tema claro e escuro, telemóvel, impressão, ecrã de chamada)
app.js                        Dados, regras de negócio, telas e tutorial
tests/regras.test.js          Testes das regras de negócio
.github/workflows/deploy.yml  Testes e publicação automática
```
