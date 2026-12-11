import Converter from "./Converter";
import type {NativeRouteProps} from "./registry";import {Layout,Section} from "./Layout";export default function Home({content:c,config}:NativeRouteProps){return <Layout c={c}><Converter language={config.language}/>{c.sections.map(s=><Section key={s.id} s={s}/> )}</Layout>}
