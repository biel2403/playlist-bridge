# Playlist Bridge

App local para importar uma playlist em texto/CSV/JSON/M3U, revisar as faixas e criar uma playlist real no Spotify.

## O que ele faz

- Importa playlists em texto, CSV, JSON simples, M3U e M3U8.
- Entende linhas no formato `Artista - Música`.
- Busca as faixas no Spotify pela Web API.
- Cria uma playlist privada no Spotify com as faixas encontradas.
- Adiciona faixas pelo endpoint atual `POST /playlists/{playlist_id}/items`.
- Gera links de busca para Spotify, YouTube Music, Apple Music e Deezer.
- Copia a playlist normalizada para colar em outro serviço.

## Como abrir

O app usa OAuth do Spotify, então é melhor rodar com um servidor local:

```powershell
node serve.mjs
```

Depois abra:

```text
http://127.0.0.1:8765/index.html
```

Não abra o `index.html` dando dois cliques no arquivo para usar Spotify. Nesse caso o navegador usa `file:///...`, e o Spotify rejeita o login com `redirect_uri: Not matching configuration`.

## Deploy na Vercel

1. Suba estes arquivos para um repositório no GitHub.
2. Na Vercel, clique em `Add New Project`.
3. Importe o repositório.
4. Use as configurações padrão. Não precisa de build command.
5. Depois do deploy, copie a URL final, por exemplo:

```text
https://playlist-bridge.vercel.app
```

6. No Spotify Developer Dashboard, adicione a Redirect URI de produção:

```text
https://playlist-bridge.vercel.app/index.html
```

7. Se quiser travar o redirect no código, edite `config.js`:

```js
window.PLAYLIST_BRIDGE_CONFIG = {
  spotifyClientId: "SEU_CLIENT_ID_AQUI",
  productionRedirectUri: "https://playlist-bridge.vercel.app/index.html",
};
```

Se `productionRedirectUri` ficar vazio, o app calcula a URL automaticamente com base no domínio atual.

## Configurando o Spotify

1. Entre no Spotify Developer Dashboard.
2. Crie um app.
3. Copie o `Client ID`.
4. Em Redirect URIs, adicione a URL local para desenvolvimento:

```text
http://127.0.0.1:8765/index.html
```

Para a Vercel, adicione também:

```text
https://SEU-PROJETO.vercel.app/index.html
```

5. Abra `config.js` e cole o `Client ID`:

```js
window.PLAYLIST_BRIDGE_CONFIG = {
  spotifyClientId: "SEU_CLIENT_ID_AQUI",
};
```

6. No Playlist Bridge, clique em `Conectar`.

O fluxo usa Authorization Code with PKCE, então não precisa colocar `Client Secret` no navegador.

## Fluxo de uso

1. Cole ou importe a playlist.
2. Clique em `Analisar playlist`.
3. Clique em `Conectar` no painel Spotify.
4. Clique em `Encontrar no Spotify`.
5. Revise os resultados.
6. Clique em `Criar playlist Spotify`.

Faixas não encontradas ficam fora da playlist criada, mas continuam visíveis para busca manual.

## Próximos passos possíveis

- Integração com YouTube via YouTube Data API.
- Melhor confirmação manual de matches antes de criar a playlist.
- Importar playlists diretamente do Spotify como origem.
- Backend opcional para guardar tokens com mais controle.
