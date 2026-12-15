"use client";
import { useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/ui";

export function ProductIdentity({
  name,
  image,
  onImageError,
  detail,
  code,
  imageSize = 52,
  href,
  children,
}: {
  name: string;
  image?: string | null;
  onImageError?: (url: string) => void;
  detail?: string | null;
  code?: string;
  imageSize?: number;
  href?: string;
  children?: ReactNode;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const photo = image && image !== failedUrl ? (
    <Image
      src={image}
      alt={href ? "" : name}
      width={imageSize}
      height={imageSize}
      unoptimized
      onError={() => {
        setFailedUrl(image);
        onImageError?.(image);
      }}
    />
  ) : (
    <span
      className="product-image-placeholder"
      role="img"
      aria-label="Chưa có ảnh sản phẩm"
    >
      <Icon name="box" size={24} />
    </span>
  );
  return (
    <div className="product-cell">
      {href ? (
        <Link
          className="product-photo-link"
          href={href}
          aria-label={`Xem chi tiết ${name}`}
        >
          {photo}
        </Link>
      ) : (
        photo
      )}
      <div>
        <strong>
          {href ? (
            <Link className="product-name-link" href={href}>{name}</Link>
          ) : name}
        </strong>
        {detail && <small>{detail}</small>}
        {code && <code className="product-code">{code}</code>}
        {children}
      </div>
    </div>
  );
}
