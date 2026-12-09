
import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react';

interface UnsavedChangesContextType {
  hasUnsavedChanges: boolean;
  setHasUnsavedChanges: (value: boolean) => void;
  confirmNavigation: () => boolean;
}

const UnsavedChangesContext =
  createContext<UnsavedChangesContextType | null>(null);

export function UnsavedChangesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const confirmNavigation = useCallback(() => {
    if (!hasUnsavedChanges) return true;

    return window.confirm(
      '저장하지 않은 변경사항이 있습니다.\n페이지를 나가면 변경사항이 사라집니다.\n계속할까요?'
    );
  }, [hasUnsavedChanges]);

  return (
    <UnsavedChangesContext.Provider
      value={{
        hasUnsavedChanges,
        setHasUnsavedChanges,
        confirmNavigation,
      }}
    >
      {children}
    </UnsavedChangesContext.Provider>
  );
}

export function useUnsavedChanges() {
  const context = useContext(UnsavedChangesContext);

  if (!context) {
    throw new Error(
      'useUnsavedChanges must be used within UnsavedChangesProvider'
    );
  }

  return context;
}
