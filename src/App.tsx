import { useEffect } from 'react';
import { Shell } from './components/Shell';
import { init, useStore } from './lib/store';
import { useRoute } from './lib/router';
import { Loading, Login } from './screens/Login';
import { Start } from './screens/Start';
import { MixList, MixScreen } from './screens/Mix';
import { Discover } from './screens/Discover';
import { Cleanup } from './screens/Cleanup';
import { Covers } from './screens/Covers';
import { PlaylistDetail, Playlists } from './screens/Playlists';

export default function App() {
  const phase = useStore((s) => s.phase);
  const route = useRoute();

  useEffect(() => {
    // Lokal immer 127.0.0.1 statt localhost (Spotify erlaubt nur die Loopback-IP als Redirect).
    if (window.location.hostname === 'localhost') {
      window.location.hostname = '127.0.0.1';
      return;
    }
    void init();
  }, []);

  if (phase === 'boot') return <div className="min-h-dvh" />;
  if (phase === 'login') return <Login />;
  if (phase === 'loading') return <Loading />;

  const [page, id] = route.path;
  let screen;
  switch (page) {
    case 'mixe':
      screen = <MixList />;
      break;
    case 'mix':
      screen = <MixScreen key={`${id}?${route.query.toString()}`} id={id ?? 'gym'} />;
      break;
    case 'entdecken':
      screen = <Discover />;
      break;
    case 'aufraeumen':
      screen = <Cleanup />;
      break;
    case 'cover':
      screen = <Covers />;
      break;
    case 'playlists':
      screen = <Playlists />;
      break;
    case 'playlist':
      screen = <PlaylistDetail key={id} id={id ?? ''} />;
      break;
    default:
      screen = <Start />;
  }
  return <Shell>{screen}</Shell>;
}
