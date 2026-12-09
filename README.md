# MozScaff — Sistema de Gestão de Aluguer de Andaimes e Cofragem (protótipo)

Protótipo navegável para demonstração ao cliente, feito com base no documento
*Levantamento de Requisitos v1.0* (Nov 2026) e nas listas de alterações seguintes.
Feito em HTML, CSS e JavaScript, sem dependências nem servidor.

**Versão online:** https://machaieie.github.io/Aluguer_Andaimes/

## Como funciona (fluxo de uma ferragem)

**Balcão**
1. **Cotação**: não é preciso cadastro (basta o nome), ou parte-se de um cliente já registado.
   O período é em **semanas** (preço semanal) ou em **dias** (taxa diária). Cada artigo pode ter
   **desconto** em %; o **desconto habitual** do cliente já vem preenchido. O mesmo artigo em várias
   linhas junta-se numa só. O **peso** das peças entra como custo de transporte (MT por kg).
   Ao total soma-se o **IVA de 16%**. A cotação pode ser **editada** até ao pagamento.
2. **Aprovação**: o interessado passa a cliente (com **ID**, ex.: `CL-0005`) e escolhe-se a obra.
3. **Proforma** para o cliente pagar, com a conta bancária da empresa.
4. **Pagamento**: a cotação passa a **fatura** (é um **adiantamento**), o material fica reservado e
   o cliente recebe um **talão com senha** (ex.: `MP-004`).

**Armazém**
5. O cliente aparece na **fila de levantamento** e é **chamado** pelo nome (ecrã de chamada).
6. **Nota de entrega** em duas vias, igual à nota em papel da MozScaff.
7. **Nota de devolução**: peças devolvidas, danificadas e em falta. As peças em falta são cobradas
   logo ao **custo de reposição**; a reparação das danificadas, pelo valor acordado.

**Faturação mensal**
8. O período de faturação vai do **dia 26 de um mês ao dia 25 do seguinte**. Cada obra recebe uma
   fatura com o **extrato de cada artigo** (saldo anterior, entregas, devoluções, dias e valor),
   o desconto, o adiantamento pago no balcão e o IVA. Com o **processamento automático** ligado,
   isto é feito sozinho quando o sistema é aberto a partir do dia 26.
9. **Fecho de conta**: quando a obra devolve todo o material, a fatura final pode sair logo, sem
   esperar pelo dia 26. Se o adiantamento for maior do que o aluguer, fica um crédito a favor do cliente.

## Regras de cálculo

Confirmadas nas proformas mensais e no relatório de inventário enviados pelo cliente
(o protótipo reproduz as duas proformas ao cêntimo — ver os testes):

- **Taxa diária** = preço semanal ÷ 7, arredondada a 2 casas (80 MT/semana → 11,43 MT/dia).
- **Valor** = taxa diária × dias × quantidade em posse.
- **Contam-se o dia de levantamento e o dia de devolução** ("a factura conta a partir da data do
  levantamento, incluindo a data da devolução", como está impresso nas notas). No dia da devolução
  ainda se paga a quantidade anterior; a nova quantidade conta a partir do dia seguinte.
- **Totais**: valor bruto − desconto = total do aluguer; − adiantamento = base tributável; + IVA 16%.

## Documentos

- **Notas de entrega e devolução** com os campos e os termos das notas em papel: cliente, obra,
  telefone, data, código, quantidade, descrição, preço unitário (entrega) ou danificado (devolução),
  "Resto em uso", matrícula do veículo, apontador, nome completo e assinatura. A numeração continua
  a dos blocos em papel (entrega a partir de 000760, devolução a partir de 00745).
- **Fatura mensal** no formato da proforma de referência, artigo a artigo.
- **Inventário** por obra e por cliente: saldo, peso, custo de reposição e valor total.

## Dados a confirmar com o cliente

- Preços, pesos e custos de reposição dos artigos *Hook on Board*, *Toe Board*, *Trap Door* e
  *Access Ladder* são valores de exemplo. Os restantes vêm das proformas e do inventário de referência.
- A conta bancária é de exemplo: altera-se em **Configurações**.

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

- Artigos por categoria e medida, com preço por semana, peso, custo de reposição e stock (RF01–RF04)
- Cotações sem cadastro ou ligadas a cliente, editáveis, com desconto, peso e IVA (RF05–RF06)
- Clientes particulares e empresas, com ID, desconto habitual, histórico de nomes e várias obras (RF07–RF09)
- Notas de entrega e devolução em duas vias, como as de papel; lista de guias por datas para imprimir (RF10–RF14)
- Mapa de movimentos, inventário e extrato por faturar de cada obra (RF15–RF18)
- Faturação por obra pelos dias reais, com IVA 16%, conta bancária e pagamento das faturas (RF19–RF25)
- Peças em falta ao custo de reposição e reparação de danificadas (RF26–RF27)
- Relatórios por período de faturação 26–25, cliente e obra (RF28–RF29)
- Faturação mensal automática e fecho de conta

Os dados ficam guardados no navegador (`localStorage`). Para voltar aos dados
iniciais: **Configurações → Repor dados de exemplo**.

## Abrir no computador

Abra o `index.html` no navegador, com duplo clique. Não precisa de instalar nada.

## Testes

Os testes verificam as regras de negócio: a reprodução ao cêntimo das duas proformas de
referência, taxa diária, dias contados, desconto, peso, IVA, edição da cotação, pagamento,
fatura do período com adiantamento, fecho de conta, peças em falta, numeração das notas,
período 26–25, processamento automático, clientes, permissões, e que todas as telas e documentos
abrem sem erros.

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
