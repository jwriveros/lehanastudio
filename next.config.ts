import type { NextConfig } from "next";

/**
 * Orígenes locales permitidos durante el desarrollo (`npm run dev`).
 * Importante: escribe únicamente el dominio o IP, sin "http://" ni el puerto ":3000".
 */
const DEV_ALLOWED_ORIGINS = [
  "localhost",
  "127.0.0.1",
  "172.19.128.1",
];

const nextConfig: NextConfig = {
  // Permite la actualización en tiempo real (HMR) al entrar por localhost o por la IP 172.x
  allowedDevOrigins: DEV_ALLOWED_ORIGINS,

  // Dominios externos autorizados para cargar imágenes optimizadas en la aplicación
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "i.pravatar.cc",
      },
      {
        protocol: "https",
        hostname: "ijbmsdypiudovdnpwwzg.supabase.co",
        port: "",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
};

export default nextConfig;