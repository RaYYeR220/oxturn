import { Footer, Nav } from "@/components/nav";
import { PlayerProvider } from "@/components/player";
import "./app.css";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <PlayerProvider>
      <div className="app">
        <Nav />
        <main className="page">{children}</main>
        <Footer />
      </div>
    </PlayerProvider>
  );
}
