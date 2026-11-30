FROM node:20-bookworm-slim
ARG CACHE_BUST=2026-11-30-v2
ENV CACHE_BUST=$CACHE_BUST

WORKDIR /app

# Installation d'openssl pour Prisma
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

# Copie des fichiers de dépendances
COPY package*.json ./
COPY prisma ./prisma/
COPY create-views.sql ./

# Installation des dépendances
RUN npm install

# Génération du client Prisma
RUN npx prisma generate

# Copie du code source
COPY . .

# COMPILATION EXPLICITE (c'est ce qui manquait !)
RUN npm run build

# Exposition du port
EXPOSE 8080

# Commande de démarrage : migrations + vues SQL + lancement
CMD ["sh", "-c", "npx prisma db push --skip-generate && npx prisma db execute --file create-views.sql && node dist/src/main.js"]