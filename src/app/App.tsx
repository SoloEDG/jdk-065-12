import { useState } from 'react';
import { Workspace } from './Workspace';
import { ReworkWorkspace } from '../features/rework';

export function App() {
  const [view, setView] = useState<'pattern' | 'rework'>('pattern');
  if (view === 'rework') return <ReworkWorkspace onBack={() => setView('pattern')} />;
  return <Workspace onOpenRework={() => setView('rework')} />;
}
