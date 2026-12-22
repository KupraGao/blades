import type { NextConfig } from "next";

const nextConfig:NextConfig={

  async redirects(){
    return [
      {source:"/delivery",destination:"/returns#delivery",permanent:true},
      {source:"/payment-methods",destination:"/returns#purchase",permanent:true},
      {source:"/withdrawal",destination:"/returns#withdrawal",permanent:true},
    ];
  },

  experimental:{
    serverActions:{
      bodySizeLimit:"10mb",
    },
  },

  images:{
    remotePatterns:[
      {
        protocol:"https",
        hostname:"kkdbbhddjfcacvtlitmw.supabase.co",
      },
      {
        protocol:"https",
        hostname:"www.benchmade.com",
      },
    ],
  },

};

export default nextConfig;