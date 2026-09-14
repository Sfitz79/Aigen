'use client';

import styled from 'styled-components';

export const PButton = styled.button`
  border-radius: ${({ theme }) => theme.components.button.borderRadius};
  background: ${({ theme }) => theme.components.button.background};
  color: ${({ theme }) => theme.components.button.color};
  box-shadow: ${({ theme }) => theme.components.button.shadow};
  font-family: ${({ theme }) => theme.typography.fontFamily};
  font-size: ${({ theme }) => theme.typography.buttonSize};
  font-weight: ${({ theme }) => theme.typography.fontWeightMedium};
  padding: 0.625rem 1.25rem;
  border: 1px solid rgba(255,255,255,0.1);
  cursor: pointer;
  transition: all 0.2s ease;
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;

  &:hover:not(:disabled) {
    background: ${({ theme }) => theme.components.button.hoverBackground};
    color: ${({ theme }) => theme.components.button.hoverColor};
    box-shadow: 0 0 22px rgba(192, 38, 211, 0.3), 0 0 18px rgba(59, 130, 246, 0.2);
  }
  &:disabled { opacity: 0.5; cursor: not-allowed; }
`;

export const PCard = styled.div`
  background: var(--pctg-surface, #E5E7EB);
  border: 1px solid var(--pctg-border, #D1D5DB);
  border-radius: ${({ theme }) => theme.components.card.borderRadius};
  box-shadow: 6px 6px 16px rgba(0, 0, 0, 0.08);
`;

export const PInput = styled.input`
  background: ${({ theme }) => theme.components.input.background};
  border: ${({ theme }) => theme.components.input.border};
  color: ${({ theme }) => theme.components.input.color};
  border-radius: 8px;
  font-family: ${({ theme }) => theme.typography.fontFamily};
  font-size: ${({ theme }) => theme.typography.bodySize};
  padding: 0.5rem 0.75rem;
  width: 100%;
  &:focus { outline: none; border-color: ${({ theme }) => theme.components.input.focusBorder}; box-shadow: 0 0 8px rgba(108,96,243,0.28); }
  &::placeholder { color: ${({ theme }) => theme.colors.textSecondary}; }
`;

export const PTextArea = styled.textarea`
  background: ${({ theme }) => theme.components.input.background};
  border: ${({ theme }) => theme.components.input.border};
  color: ${({ theme }) => theme.components.input.color};
  border-radius: 8px;
  font-family: ${({ theme }) => theme.typography.fontFamily};
  font-size: ${({ theme }) => theme.typography.bodySize};
  padding: 0.625rem 0.75rem;
  width: 100%;
  &:focus { outline: none; border-color: ${({ theme }) => theme.components.input.focusBorder}; box-shadow: 0 0 8px rgba(108,96,243,0.28); }
  &::placeholder { color: ${({ theme }) => theme.colors.textSecondary}; }
`;

export const PSelect = styled.select`
  background: ${({ theme }) => theme.components.input.background};
  border: ${({ theme }) => theme.components.input.border};
  color: ${({ theme }) => theme.components.input.color};
  border-radius: 8px;
  font-family: ${({ theme }) => theme.typography.fontFamily};
  font-size: ${({ theme }) => theme.typography.bodySize};
  padding: 0.5rem 0.625rem;
  &:focus { outline: none; border-color: ${({ theme }) => theme.components.input.focusBorder}; }
`;
