import type { NextConfig } from "next";

const nextConfig:NextConfig={

  async redirects(){
    return [
      {source:"/delivery",destination:"/returns",permanent:true},
      {source:"/payment-methods",destination:"/returns",permanent:true},
      {source:"/withdrawal",destination:"/returns",permanent:true},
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