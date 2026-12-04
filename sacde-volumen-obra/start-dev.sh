#!/bin/bash
# Levanta la app local contra el CAP desplegado en BTP.
#
#   npm run start-dev        → DEV (default.env)
#   npm run start-qas        → QAS (qas.env)
#
# Cada .env (ver qas.env.example) tiene:
#   BTP_CLIENT_ID / BTP_CLIENT_SECRET  → del service key de sacde-monitor-auth (XSUAA) del espacio
#   BTP_TOKEN_URL                      → <url del service key>/oauth/token
#   CAP_URL                            → URL de la app sacde-monitor-srv del espacio
#
# Arma ui5-<entorno>.local.yaml (en .gitignore) a partir de ui5.yaml con la URL
# y el token del entorno: ui5.yaml no se modifica.

set -e

ENTORNO="${1:-dev}"
case "$ENTORNO" in
  dev) ENV_FILE="default.env" ;;
  qas) ENV_FILE="qas.env" ;;
  *)   echo "❌ Entorno desconocido: $ENTORNO (usar dev o qas)"; exit 1 ;;
esac

if [ ! -f "$ENV_FILE" ]; then
  echo "❌ Falta $ENV_FILE. Copiar qas.env.example y completarlo con los datos del espacio."
  exit 1
fi

# Cargar variables. No se usa `source`: el client secret de XSUAA suele tener
# "$" (bash lo expandiría) y los valores copiados del JSON del service key
# pueden traer comillas o comas sueltas. Se lee cada KEY=VALOR literal, se
# descarta el comentario final (" # …") y se limpian comillas/comas de los bordes.
while IFS= read -r LINEA || [ -n "$LINEA" ]; do
  LINEA="${LINEA%$'\r'}"
  [[ "$LINEA" =~ ^[[:space:]]*(#|$) ]] && continue
  [[ "$LINEA" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ ]] || continue
  CLAVE="${BASH_REMATCH[1]}"
  VALOR="${BASH_REMATCH[2]}"
  VALOR="${VALOR%%[[:space:]]#*}"                                   # comentario final
  VALOR="$(printf '%s' "$VALOR" | sed -e 's/^[[:space:]"'"'"',]*//' -e 's/[[:space:]"'"'"',]*$//')"
  printf -v "$CLAVE" '%s' "$VALOR"
  export "${CLAVE?}"
done < "$ENV_FILE"

# Valores de DEV si default.env no los trae (compatibilidad con el .env anterior)
if [ "$ENTORNO" = "dev" ]; then
  BTP_TOKEN_URL="${BTP_TOKEN_URL:-https://workzone-dev-br-o3tw57nz.authentication.br10.hana.ondemand.com/oauth/token}"
  CAP_URL="${CAP_URL:-https://sociedad-argentina-de-construccion-y-desarrollo-estrate59dc2296.cfapps.br10.hana.ondemand.com/}"
fi

for VAR in BTP_CLIENT_ID BTP_CLIENT_SECRET BTP_TOKEN_URL CAP_URL; do
  if [ -z "${!VAR}" ]; then
    echo "❌ Falta $VAR en $ENV_FILE"
    exit 1
  fi
done

# Obtener token (client_credentials con la authority Reporting)
TOKEN=$(curl -s -X POST "$BTP_TOKEN_URL" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  --data-urlencode "grant_type=client_credentials" \
  --data-urlencode "client_id=$BTP_CLIENT_ID" \
  --data-urlencode "client_secret=$BTP_CLIENT_SECRET" \
  | node -e "process.stdin.resume();let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{try{console.log(JSON.parse(d).access_token||'')}catch{console.log('')}})")

if [ -z "$TOKEN" ] || [ "$TOKEN" = "undefined" ] || [ "$TOKEN" = "null" ]; then
  echo "❌ Error obteniendo token. Verificá BTP_CLIENT_ID, BTP_CLIENT_SECRET y BTP_TOKEN_URL en $ENV_FILE"
  exit 1
fi

echo "✅ [$ENTORNO] Token obtenido: ${TOKEN:0:30}..."
echo "✅ [$ENTORNO] CAP: $CAP_URL"

CONFIG="ui5-$ENTORNO.local.yaml"
# Copia de ui5.yaml con la URL del CAP y el token del entorno
sed -e "s|^\(\s*url:\s*\)https://[^ ]*cfapps[^ ]*|\1$CAP_URL|" \
    -e "s|Bearer [^\"]*\"|Bearer $TOKEN\"|g" \
    ui5.yaml > "$CONFIG"

npx fiori run --config "./$CONFIG" --open "test/flp.html#app-preview"
