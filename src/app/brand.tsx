import Image from "next/image";

export default function Brand({ decorative = false }: { decorative?: boolean }) {
  return <Image className="brand-logo" src="/petersen-logo.png"
    alt={decorative ? "" : "Petersen Immobilien Management"} width={520} height={145} unoptimized />;
}
