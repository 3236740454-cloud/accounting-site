import { createBrowserRouter } from 'react-router-dom';
import { App } from './App';
import { ComprehensivePlaceholder } from './placeholder/ComprehensivePlaceholder';
import { HomePlaceholder } from './placeholder/HomePlaceholder';
import { LoginPlaceholder } from './placeholder/LoginPlaceholder';
import { NotFoundPlaceholder } from './placeholder/NotFoundPlaceholder';
import { SearchPlaceholder } from './placeholder/SearchPlaceholder';
import { SubjectPlaceholder } from './placeholder/SubjectPlaceholder';

/** T00 占位路由：与 05 §2 一致；T06 由 left-nav 替换为正式页面与守卫。 */
export const router = createBrowserRouter([
  {
    path: '/',
    element: <App />,
    children: [
      { index: true, element: <HomePlaceholder /> },
      { path: 'subjects/:subjectId', element: <SubjectPlaceholder /> },
      { path: 'subjects/comprehensive', element: <ComprehensivePlaceholder /> },
      { path: 'search', element: <SearchPlaceholder /> },
      { path: 'login', element: <LoginPlaceholder /> },
      { path: '*', element: <NotFoundPlaceholder /> },
    ],
  },
]);
